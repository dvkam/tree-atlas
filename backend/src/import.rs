//! Imports validated static releases into PostgreSQL, one transaction per release.

use crate::normalize::{NORMALIZATION_VERSION, normalize_text};
use crate::release::{self, DatasetEntry, Loaded, Record};
use crate::suggest::{LOCATION, SPECIES, TAG};
use anyhow::{Context, Result, bail, ensure};
use bytes::Bytes;
use futures_util::SinkExt;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tokio_postgres::Client;

pub const SCHEMA_SQL: &str = include_str!("../sql/schema.sql");
pub const SCHEMA_VERSION: i32 = 5;

#[derive(Debug, Clone, Default)]
pub struct ImportOptions {
    pub data_dir: PathBuf,
    /// Dataset IDs to import; empty with `all` imports every manifest dataset.
    pub datasets: Vec<String>,
    pub all: bool,
    /// Also import archived releases of the selected datasets (`releases/*/dataset.json` that
    /// the manifest no longer points to). They become servable for saved links but not active.
    pub include_archived: bool,
    /// Accept a version-two or version-three release whose identity hash cannot be reproduced.
    pub allow_unverified_identity: bool,
}

#[derive(Debug, Default)]
pub struct ImportReport {
    pub imported: Vec<ImportedRelease>,
    pub activated: Vec<String>,
    pub skipped: Vec<String>,
}

#[derive(Debug)]
pub struct ImportedRelease {
    pub release: String,
    pub records: u32,
    pub located: u32,
    pub format_version: u8,
    pub identity_scheme: Option<String>,
    pub detail_order_matches_index: bool,
    pub seconds: f64,
}

pub async fn apply_schema(client: &Client) -> Result<()> {
    client
        .batch_execute(SCHEMA_SQL)
        .await
        .context("applying schema.sql")?;
    // The first import fixes the normalisation version for the database's lifetime: search
    // columns are only comparable with terms normalised the same way.
    client
        .execute(
            "INSERT INTO atlas.normalization (id, version) VALUES (1, $1) ON CONFLICT (id) DO NOTHING",
            &[&NORMALIZATION_VERSION],
        )
        .await
        .context("recording the normalisation version")?;
    Ok(())
}

/// Refuses a database with another schema version, or whose search columns were normalised
/// under another version of the normalisation contract (re-import into a new database).
pub async fn check_schema(client: &Client) -> Result<()> {
    let row = client
        .query_opt(
            "SELECT (SELECT max(version) FROM atlas.schema_version),
                    (SELECT version FROM atlas.normalization WHERE id = 1)",
            &[],
        )
        .await
        .context("atlas schema is missing; run tree-atlas-import --init-schema")?;
    let version: Option<i32> = row.as_ref().and_then(|r| r.get(0));
    ensure!(
        version == Some(SCHEMA_VERSION),
        "atlas schema version {version:?} is not {SCHEMA_VERSION}"
    );
    let normalization: Option<i32> = row.and_then(|r| r.get(1));
    ensure!(
        normalization == Some(NORMALIZATION_VERSION),
        "the database was normalised with version {normalization:?} of the normalisation \
         contract, this build uses {NORMALIZATION_VERSION}; import into a new database"
    );
    Ok(())
}

pub async fn run(
    client: &mut Client,
    options: &ImportOptions,
    log: &dyn Fn(&str),
) -> Result<ImportReport> {
    ensure!(
        options.all || !options.datasets.is_empty(),
        "choose --all or at least one --dataset"
    );
    check_schema(client).await?;
    let manifest = release::read_manifest(&options.data_dir)?;
    let selected = |id: &str| options.all || options.datasets.iter().any(|d| d == id);
    for wanted in &options.datasets {
        ensure!(
            manifest.datasets.iter().any(|d| &d.id == wanted),
            "dataset {wanted} is not in manifest.json"
        );
    }
    let mut targets: Vec<(DatasetEntry, bool)> = manifest
        .datasets
        .iter()
        .filter(|d| selected(&d.id))
        .map(|d| (d.clone(), true))
        .collect();
    if options.include_archived {
        for entry in release::read_release_entries(&options.data_dir)? {
            let current = manifest.datasets.iter().any(|d| d.release == entry.release);
            if selected(&entry.id) && !current {
                targets.push((entry, false));
            }
        }
    }

    // Phase 1: import and validate every release; nothing changes what the API serves yet.
    let mut report = ImportReport::default();
    let mut publish: Vec<String> = Vec::new();
    for (entry, activate) in targets {
        let existing = client
            .query_opt(
                "SELECT status, is_active FROM atlas.releases WHERE release = $1",
                &[&entry.release],
            )
            .await?;
        if let Some(row) = existing {
            let status: String = row.get(0);
            let is_active: bool = row.get(1);
            match status.as_str() {
                "retired" if activate => bail!(
                    "{} is retired and cannot be served again; publish a new release",
                    entry.release
                ),
                "retired" => {
                    log(&format!("SKIP {} (retired)", entry.release));
                    report.skipped.push(entry.release.clone());
                }
                "staged" | "validated" if activate => {
                    if is_active {
                        log(&format!("SKIP {} (already active)", entry.release));
                        report.skipped.push(entry.release.clone());
                    } else {
                        report.activated.push(entry.release.clone());
                    }
                    // Activating an active release changes nothing; listing it keeps the
                    // publication complete.
                    publish.push(entry.release.clone());
                }
                _ => {
                    log(&format!("SKIP {} (already {status})", entry.release));
                    report.skipped.push(entry.release.clone());
                }
            }
            continue;
        }
        let imported = import_release(
            client,
            &options.data_dir,
            &entry,
            options.allow_unverified_identity,
        )
        .await
        .with_context(|| format!("importing {}", entry.release))?;
        log(&format!(
            "IMPORTED {} ({} records, {} located, format v{}, identity {}, {}, {:.1} s){}",
            imported.release,
            imported.records,
            imported.located,
            imported.format_version,
            imported
                .identity_scheme
                .as_deref()
                .unwrap_or("not reproducible (legacy format)"),
            if imported.detail_order_matches_index {
                "detail order = index order"
            } else {
                "detail order differs from index order"
            },
            imported.seconds,
            if activate {
                ", to publish"
            } else {
                ", archived"
            }
        ));
        if activate {
            report.activated.push(imported.release.clone());
            publish.push(imported.release.clone());
        }
        report.imported.push(imported);
    }

    // Phase 2: one transaction switches every published release and the catalogue pointer
    // (date, provenance, order), so the API serves either the previous publication or this one.
    let order: Vec<String> = manifest.datasets.iter().map(|d| d.id.clone()).collect();
    let tx = client.transaction().await?;
    for release in &publish {
        tx.execute("SELECT atlas.activate_release($1)", &[release])
            .await
            .with_context(|| format!("activating {release}"))?;
    }
    tx.execute(
        "INSERT INTO atlas.catalogue (id, published_at, provenance, dataset_order)
             VALUES (1, $1, $2, $3)
             ON CONFLICT (id) DO UPDATE SET published_at = EXCLUDED.published_at,
               provenance = EXCLUDED.provenance, dataset_order = EXCLUDED.dataset_order,
               updated_at = now()",
        &[&manifest.published_at, &manifest.provenance, &order],
    )
    .await
    .context("updating atlas.catalogue")?;
    tx.commit().await.context("publishing")?;
    for release in &report.activated {
        log(&format!("ACTIVATED {release}"));
    }
    Ok(report)
}

fn escape_copy(value: &str, out: &mut String) {
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '\t' => out.push_str("\\t"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            _ => out.push(ch),
        }
    }
}

/// The narrow, searchable row of a record (atlas.records).
fn record_row(key: i32, record: &Record, out: &mut String) {
    let _ = write!(out, "{key}\t{}\t", record.ordinal);
    escape_copy(&record.source_id, out);
    out.push('\t');
    escape_copy(&normalize_text(&record.source_id), out);
    match record.position {
        // Display for f64 writes the shortest digits that round-trip; PostgreSQL parses them back
        // to the identical float64.
        Some((lon, lat)) => {
            let _ = write!(out, "\t{lon}\t{lat}");
        }
        None => out.push_str("\t\\N\t\\N"),
    }
    for reference in record.refs {
        match reference {
            Some(r) => {
                let _ = write!(out, "\t{r}");
            }
            None => out.push_str("\t\\N"),
        }
    }
    out.push('\n');
}

/// The full record (atlas.details).
fn detail_row(key: i32, record: &Record, out: &mut String) -> Result<()> {
    let _ = write!(out, "{key}\t{}\t", record.ordinal);
    escape_copy(&serde_json::to_string(&record.canonical)?, out);
    out.push('\n');
    Ok(())
}

async fn copy_bytes(
    tx: &tokio_postgres::Transaction<'_>,
    statement: &str,
    bytes: Vec<u8>,
) -> Result<()> {
    let sink = tx.copy_in(statement).await?;
    futures_util::pin_mut!(sink);
    let bytes = Bytes::from(bytes);
    let mut offset = 0;
    while offset < bytes.len() {
        let end = (offset + CHUNK_BYTES).min(bytes.len());
        sink.send(bytes.slice(offset..end)).await?;
        offset = end;
    }
    sink.finish().await?;
    Ok(())
}

/// Per dictionary string: record fields that use it and their kinds (bits of src/suggest.ts).
type Usage = Vec<(u32, u8)>;
/// Every record's dictionary references, kept to count records per normalised value afterwards.
type RecordRefs = Vec<[Option<u32>; 4]>;

const CHUNK_BYTES: usize = 1 << 20;

async fn import_release(
    client: &mut Client,
    data_dir: &Path,
    entry: &DatasetEntry,
    allow_unverified_identity: bool,
) -> Result<ImportedRelease> {
    let started = Instant::now();
    let tx = client.transaction().await?;
    tx.batch_execute("SET LOCAL maintenance_work_mem = '256MB'")
        .await?;
    let expected_count = i32::try_from(entry.count)?;
    let expected_located = i32::try_from(entry.located_count.unwrap_or(0))?;
    let key: i32 = tx
        .query_one(
            "INSERT INTO atlas.releases (dataset, release, dataset_meta, expected_count, expected_located_count)
             VALUES ($1, $2, $3, $4, $5) RETURNING key",
            &[&entry.id, &entry.release, &entry.meta, &expected_count, &expected_located],
        )
        .await?
        .get(0);
    let records = format!("records_{key}");
    let details = format!("details_{key}");
    tx.batch_execute(&format!(
        "CREATE TABLE atlas.{records} (LIKE atlas.records INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
         ALTER TABLE atlas.{records} ADD CONSTRAINT {records}_key CHECK (release_key = {key});
         CREATE TABLE atlas.{details} (LIKE atlas.details INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
         ALTER TABLE atlas.{details} ADD CONSTRAINT {details}_key CHECK (release_key = {key});"
    ))
    .await?;

    // A blocking thread reads and validates the release. Full records stream straight into
    // COPY (the channel applies backpressure); the narrow searchable rows, about 70 bytes per
    // record, are kept and copied once the details are in.
    let (sender, mut receiver) = tokio::sync::mpsc::channel::<Bytes>(8);
    let reader_dir = data_dir.to_path_buf();
    let reader_entry = entry.clone();
    let reader =
        tokio::task::spawn_blocking(move || -> Result<(Loaded, Vec<u8>, Usage, RecordRefs)> {
            let mut buffer = String::with_capacity(CHUNK_BYTES + 4096);
            let mut narrow = String::new();
            // Per dictionary string: record fields that use it and their kinds (src/suggest.ts).
            let mut usage: Usage = Vec::new();
            let mut record_refs: RecordRefs = Vec::new();
            let mut emit = |record: Record| -> Result<()> {
                record_refs.push(record.refs);
                for (reference, kind) in record
                    .refs
                    .into_iter()
                    .zip([TAG, SPECIES, SPECIES, LOCATION])
                {
                    if let Some(r) = reference {
                        let r = r as usize;
                        if usage.len() <= r {
                            usage.resize(r + 1, (0, 0));
                        }
                        usage[r].0 += 1;
                        usage[r].1 |= kind;
                    }
                }
                record_row(key, &record, &mut narrow);
                detail_row(key, &record, &mut buffer)?;
                if buffer.len() >= CHUNK_BYTES {
                    let chunk = Bytes::from(std::mem::take(&mut buffer));
                    sender
                        .blocking_send(chunk)
                        .map_err(|_| anyhow::anyhow!("COPY stream closed"))?;
                }
                Ok(())
            };
            let loaded = release::stream_release(&reader_dir, &reader_entry, &mut emit)?;
            if !buffer.is_empty() {
                sender
                    .blocking_send(Bytes::from(buffer))
                    .map_err(|_| anyhow::anyhow!("COPY stream closed"))?;
            }
            Ok((loaded, narrow.into_bytes(), usage, record_refs))
        });

    let sink = tx
        .copy_in(&format!(
            "COPY atlas.{details} (release_key, ordinal, canonical) FROM STDIN"
        ))
        .await?;
    futures_util::pin_mut!(sink);
    let mut copy_error = None;
    while let Some(chunk) = receiver.recv().await {
        if let Err(error) = sink.send(chunk).await {
            copy_error = Some(error);
            break;
        }
    }
    drop(receiver);
    let loaded = reader.await.context("release reader panicked")?;
    if let Some(error) = copy_error {
        // The database error explains the failure better than the reader's closed channel.
        return Err(error.into());
    }
    let (loaded, narrow, usage, record_refs) = loaded?;
    sink.finish().await?;
    copy_bytes(
        &tx,
        &format!(
            "COPY atlas.{records} (release_key, ordinal, source_id, search_id, lon, lat,
               tag_ref, scientific_ref, common_ref, location_ref) FROM STDIN"
        ),
        narrow,
    )
    .await?;

    if loaded.format_version >= 2 && loaded.identity_scheme.is_none() && !allow_unverified_identity
    {
        bail!(
            "the release ID of {} does not match a SHA-256 of its provenance and records; \
             the files differ from what was published (use --allow-unverified-identity to override)",
            entry.release
        );
    }

    // Records per normalised value, each record counted once however many of its fields (or
    // spellings) carry the value.
    let normalized: Vec<String> = loaded
        .dictionary
        .iter()
        .map(|v| normalize_text(v))
        .collect();
    let mut value_of = Vec::with_capacity(normalized.len());
    let mut ids: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
    for text in &normalized {
        let next = ids.len();
        value_of.push(*ids.entry(text.as_str()).or_insert(next));
    }
    let mut value_records = vec![0u32; ids.len()];
    for refs in &record_refs {
        let mut seen: [Option<usize>; 4] = [None; 4];
        for (slot, reference) in refs.iter().enumerate() {
            let Some(id) = reference.and_then(|r| value_of.get(r as usize).copied()) else {
                continue;
            };
            if !seen[..slot].contains(&Some(id)) {
                value_records[id] += 1;
            }
            seen[slot] = Some(id);
        }
    }
    drop(record_refs);
    let mut buffer = String::new();
    for (ordinal, value) in loaded.dictionary.iter().enumerate() {
        let _ = write!(buffer, "{key}\t{ordinal}\t");
        escape_copy(value, &mut buffer);
        buffer.push('\t');
        escape_copy(&normalized[ordinal], &mut buffer);
        let (uses, fields) = usage.get(ordinal).copied().unwrap_or((0, 0));
        let records = value_records[value_of[ordinal]];
        let _ = writeln!(buffer, "\t{uses}\t{fields}\t{records}");
    }
    copy_bytes(
        &tx,
        "COPY atlas.dictionary (release_key, ordinal, value, normalized, spelling_uses, fields,
           value_records) FROM STDIN",
        buffer.into_bytes(),
    )
    .await?;

    tx.execute(
        "INSERT INTO atlas.release_geometry (release_key, coordinates) VALUES ($1, $2)",
        &[&key, &loaded.geometry],
    )
    .await?;
    let located = i32::try_from(loaded.located)?;
    tx.execute(
        "UPDATE atlas.releases SET identity_scheme = $2, identity_verified = $3,
           id_alphabet = $4, id_max_chars = $5, expected_located_count = $6
         WHERE key = $1",
        &[
            &key,
            &loaded.identity_scheme,
            &loaded.identity_scheme.is_some(),
            &loaded.id_alphabet,
            &i32::try_from(loaded.id_max_chars)?,
            &if entry.located_count.is_some() {
                expected_located
            } else {
                located
            },
        ],
    )
    .await?;

    // Indexes are built after the bulk load, then the table becomes the release's partition.
    tx.batch_execute(&format!(
        "ALTER TABLE atlas.{records} ADD CONSTRAINT {records}_pkey PRIMARY KEY (ordinal);
         ALTER TABLE atlas.{records} ADD CONSTRAINT {records}_source_id UNIQUE (source_id);
         CREATE INDEX {records}_search_id ON atlas.{records} USING gin (search_id gin_trgm_ops);
         CREATE INDEX {records}_tag ON atlas.{records} (tag_ref);
         CREATE INDEX {records}_scientific ON atlas.{records} (scientific_ref);
         CREATE INDEX {records}_common ON atlas.{records} (common_ref);
         CREATE INDEX {records}_location ON atlas.{records} (location_ref);
         ALTER TABLE atlas.{details} ADD CONSTRAINT {details}_pkey PRIMARY KEY (ordinal);
         ALTER TABLE atlas.records ATTACH PARTITION atlas.{records} FOR VALUES IN ({key});
         ALTER TABLE atlas.details ATTACH PARTITION atlas.{details} FOR VALUES IN ({key});
         CREATE TRIGGER {records}_no_truncate BEFORE TRUNCATE ON atlas.{records}
           FOR EACH STATEMENT EXECUTE FUNCTION atlas.forbid_truncate();
         CREATE TRIGGER {details}_no_truncate BEFORE TRUNCATE ON atlas.{details}
           FOR EACH STATEMENT EXECUTE FUNCTION atlas.forbid_truncate();"
    ))
    .await?;
    tx.execute("SELECT atlas.finish_loading($1)", &[&entry.release])
        .await?;
    tx.execute("SELECT atlas.validate_release($1)", &[&entry.release])
        .await?;
    tx.commit().await?;
    // Statistics and the visibility map, so the planner and index-only scans work at once.
    // Separate statements: a multi-statement batch would run as one transaction block.
    client
        .batch_execute(&format!("VACUUM (ANALYZE) atlas.{records}"))
        .await?;
    client
        .batch_execute(&format!("VACUUM (ANALYZE) atlas.{details}"))
        .await?;
    client.batch_execute("ANALYZE atlas.dictionary").await?;
    Ok(ImportedRelease {
        release: entry.release.clone(),
        records: loaded.count,
        located: loaded.located,
        format_version: loaded.format_version,
        identity_scheme: loaded.identity_scheme,
        detail_order_matches_index: loaded.detail_order_matches_index,
        seconds: started.elapsed().as_secs_f64(),
    })
}

/// Retires a release through the audited schema function.
pub async fn retire(client: &Client, release: &str, reason: &str) -> Result<()> {
    check_schema(client).await?;
    client
        .execute("SELECT atlas.retire_release($1, $2)", &[&release, &reason])
        .await
        .with_context(|| format!("retiring {release}"))?;
    Ok(())
}
