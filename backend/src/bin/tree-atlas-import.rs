use anyhow::{Context, Result, bail};
use bytes::Bytes;
use clap::Parser;
use flate2::read::GzDecoder;
use futures_util::SinkExt;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tokio_postgres::NoTls;
use tree_atlas_backend::normalize::{build_search_text, normalize_opt, normalize_text};

#[derive(Parser, Debug)]
#[command(
    name = "tree-atlas-import",
    about = "Stream immutable Tree Atlas releases into PostgreSQL 19"
)]
struct Args {
    #[arg(
        long,
        env = "DATABASE_URL",
        default_value = "postgres://tree_atlas:tree_atlas_dev@127.0.0.1:5432/tree_atlas"
    )]
    database_url: String,

    #[arg(long, default_value = "public/data")]
    data_dir: PathBuf,

    /// Dataset IDs to import (repeatable). Omit and pass --all to import every dataset in manifest.json.
    #[arg(long = "dataset")]
    datasets: Vec<String>,

    /// Import all datasets listed in manifest.json.
    #[arg(long)]
    all: bool,

    /// Apply backend/sql/schema.sql before importing.
    #[arg(long)]
    init_schema: bool,

    /// Path to schema.sql when --init-schema is set.
    #[arg(long, default_value = "backend/sql/schema.sql")]
    schema_file: PathBuf,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestFile {
    published_at: String,
    provenance: String,
    datasets: Vec<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DescriptorFile {
    dataset: String,
    release: String,
    details: Option<Vec<ShardRef>>,
    trees: Option<Vec<Value>>,
}

#[derive(Debug, Deserialize)]
struct ShardRef {
    file: String,
    sha256: String,
    count: usize,
}

#[derive(Debug, Deserialize)]
struct ShardFile {
    dataset: String,
    release: String,
    trees: Vec<Value>,
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    hex::encode(h.finalize())
}

fn escape_copy_field(value: &str, out: &mut String) {
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str(r"\\"),
            '\t' => out.push_str(r"\t"),
            '\n' => out.push_str(r"\n"),
            '\r' => out.push_str(r"\r"),
            _ => out.push(ch),
        }
    }
}

fn push_opt_field(value: Option<&str>, out: &mut String) {
    match value {
        Some(v) => escape_copy_field(v, out),
        None => out.push_str(r"\N"),
    }
}

fn read_checked(data_dir: &Path, rel: &str, expected_sha: &str) -> Result<Vec<u8>> {
    let path = data_dir.join(rel);
    let bytes = fs::read(&path).with_context(|| format!("failed reading {}", path.display()))?;
    let actual = sha256_hex(&bytes);
    if actual != expected_sha {
        bail!("SHA-256 mismatch for {rel}: expected {expected_sha}, got {actual}");
    }
    Ok(bytes)
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    if !args.all && args.datasets.is_empty() {
        bail!("Specify --all or at least one --dataset <id>");
    }

    let (mut client, connection) = tokio_postgres::connect(&args.database_url, NoTls)
        .await
        .context("failed connecting to PostgreSQL")?;
    tokio::spawn(async move {
        if let Err(err) = connection.await {
            eprintln!("postgres connection error: {err}");
        }
    });

    if args.init_schema {
        let schema_sql = fs::read_to_string(&args.schema_file)
            .with_context(|| format!("failed reading {}", args.schema_file.display()))?;
        client
            .batch_execute(&schema_sql)
            .await
            .context("failed applying schema.sql")?;
        println!("Applied schema from {}", args.schema_file.display());
    }

    let manifest_bytes = fs::read(args.data_dir.join("manifest.json"))
        .with_context(|| format!("failed reading {}/manifest.json", args.data_dir.display()))?;
    let manifest: ManifestFile =
        serde_json::from_slice(&manifest_bytes).context("invalid manifest.json")?;

    client
        .execute(
            "INSERT INTO atlas.catalogue_meta (id, published_at, provenance)
             VALUES (1, $1, $2)
             ON CONFLICT (id) DO UPDATE
               SET published_at = EXCLUDED.published_at, provenance = EXCLUDED.provenance",
            &[&manifest.published_at, &manifest.provenance],
        )
        .await
        .context("failed updating atlas.catalogue_meta")?;

    let mut targets: Vec<(Value, bool)> = manifest
        .datasets
        .iter()
        .filter(|d| {
            let id = d.get("id").and_then(Value::as_str).unwrap_or("");
            args.all || args.datasets.iter().any(|wanted| wanted == id)
        })
        .map(|d| (d.clone(), true))
        .collect();

    if targets.is_empty() {
        bail!("No matching datasets found in manifest.json");
    }

    // Also include archived snapshots under `<data_dir>/releases/*/dataset.json` as validated (non-active) releases.
    let active_keys: std::collections::HashSet<(String, String)> = targets
        .iter()
        .filter_map(|(d, _)| {
            Some((
                d.get("id")?.as_str()?.to_owned(),
                d.get("release")?.as_str()?.to_owned(),
            ))
        })
        .collect();
    if let Ok(entries) = fs::read_dir(args.data_dir.join("releases")) {
        for entry in entries.flatten() {
            let meta_path = entry.path().join("dataset.json");
            if !meta_path.is_file() {
                continue;
            }
            if let Ok(bytes) = fs::read(&meta_path)
                && let Ok(meta) = serde_json::from_slice::<Value>(&bytes)
                && let (Some(id), Some(rel)) = (
                    meta.get("id").and_then(Value::as_str),
                    meta.get("release").and_then(Value::as_str),
                )
                && (args.all || args.datasets.iter().any(|wanted| wanted == id))
                && !active_keys.contains(&(id.to_owned(), rel.to_owned()))
            {
                targets.push((meta, false));
            }
        }
    }

    let total_started = Instant::now();
    let mut imported_any = false;

    for (dataset_meta, activate) in targets {
        let id = dataset_meta["id"].as_str().context("missing dataset.id")?;
        let release = dataset_meta["release"]
            .as_str()
            .context("missing dataset.release")?;
        let expected_count = dataset_meta["count"]
            .as_i64()
            .context("missing dataset.count")?;
        let expected_located = dataset_meta
            .get("locatedCount")
            .and_then(Value::as_i64)
            .unwrap_or(expected_count);
        let descriptor_file = dataset_meta["file"]
            .as_str()
            .context("missing dataset.file")?;
        let descriptor_sha = dataset_meta["sha256"]
            .as_str()
            .context("missing dataset.sha256")?;

        let existing = client
            .query_opt(
                "SELECT status, is_active FROM atlas.releases WHERE dataset = $1 AND release = $2",
                &[&id, &release],
            )
            .await?;

        if let Some(row) = existing {
            let status: String = row.get(0);
            let is_active: bool = row.get(1);
            if status == "validated" && (!activate || is_active) {
                println!("SKIP {id}/{release} (already validated)");
                continue;
            }
            if status == "staged" || status == "validated" {
                let fn_name = if activate {
                    "atlas.activate_release"
                } else {
                    "atlas.validate_release"
                };
                client
                    .execute(&format!("SELECT {fn_name}($1, $2)"), &[&id, &release])
                    .await?;
                println!(
                    "{} {id}/{release}",
                    if activate { "ACTIVATED" } else { "VALIDATED" }
                );
                continue;
            }
            bail!("Release {id}/{release} is in unexpected state '{status}'");
        }

        let started = Instant::now();
        let desc_bytes = read_checked(&args.data_dir, descriptor_file, descriptor_sha)?;
        let descriptor: DescriptorFile = serde_json::from_slice(&desc_bytes)
            .with_context(|| format!("invalid {descriptor_file}"))?;
        if descriptor.dataset != id || descriptor.release != release {
            bail!("Descriptor identity mismatch for {id}/{release}");
        }

        let mut id_hasher = Sha256::new();
        let mut content_hasher = Sha256::new();
        let mut dict_map: HashMap<String, i64> = HashMap::new();
        let mut dict_order: Vec<(i64, String, String)> = Vec::new();

        // Pre-pass or streaming: compute hashes while buffering COPY chunks into transaction.
        // We compute identity/content hashes on the fly and update release metadata before finish_loading.
        let placeholder_sha = "0".repeat(64);
        let tx = client.transaction().await?;
        tx.execute(
            "INSERT INTO atlas.releases
             (dataset, release, dataset_meta, expected_count, expected_located_count, identity_sha256, content_sha256)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
            &[
                &id,
                &release,
                &dataset_meta,
                &expected_count,
                &expected_located,
                &placeholder_sha,
                &placeholder_sha,
            ],
        )
        .await?;

        let copy_sink = tx
            .copy_in(
                "COPY atlas.records
                 (dataset, release, ordinal, source_id, lon, lat,
                  search_id, search_tag, search_scientific, search_common, search_location,
                  search_text, summary, canonical)
                 FROM STDIN WITH (FORMAT text)",
            )
            .await?;
        futures_util::pin_mut!(copy_sink);

        let mut ordinal: i64 = 0;
        let mut located: i64 = 0;
        let mut buffer = String::with_capacity(512 * 1024);

        let tree_batches: Vec<Vec<Value>> = if let Some(shards) = descriptor.details {
            let mut batches = Vec::with_capacity(shards.len());
            for shard_ref in &shards {
                let gz_bytes = read_checked(&args.data_dir, &shard_ref.file, &shard_ref.sha256)?;
                let mut decoder = GzDecoder::new(&gz_bytes[..]);
                let mut json_bytes = Vec::new();
                decoder
                    .read_to_end(&mut json_bytes)
                    .with_context(|| format!("gzip decode failed for {}", shard_ref.file))?;
                let shard: ShardFile = serde_json::from_slice(&json_bytes)
                    .with_context(|| format!("invalid JSON in {}", shard_ref.file))?;
                if shard.dataset != id
                    || shard.release != release
                    || shard.trees.len() != shard_ref.count
                {
                    bail!("Shard count/identity mismatch in {}", shard_ref.file);
                }
                batches.push(shard.trees);
            }
            batches
        } else if let Some(trees) = descriptor.trees {
            vec![trees]
        } else {
            bail!("Descriptor {descriptor_file} has neither 'details' nor 'trees'");
        };

        for batch in &tree_batches {
            for tree in batch {
                let source_id = tree["sourceId"].as_str().context("missing sourceId")?;
                let position = &tree["position"];
                let (lon, lat) = if position.is_null() {
                    (None, None)
                } else {
                    let arr = position
                        .as_array()
                        .context("position must be array or null")?;
                    if arr.len() != 2 {
                        bail!("position length != 2 for {source_id}");
                    }
                    located += 1;
                    (arr[0].as_f64(), arr[1].as_f64())
                };

                let tag = tree.get("tag").and_then(Value::as_str);
                let scientific = tree.get("scientificName").and_then(Value::as_str);
                let common = tree.get("commonName").and_then(Value::as_str);
                let location = tree.get("location").and_then(Value::as_str);

                for raw in [tag, scientific, common, location].into_iter().flatten() {
                    if !dict_map.contains_key(raw) {
                        let idx = dict_order.len() as i64;
                        let owned = raw.to_owned();
                        let norm = normalize_text(raw);
                        dict_map.insert(owned.clone(), idx);
                        dict_order.push((idx, owned, norm));
                    }
                }

                let search_id = normalize_text(source_id);
                let search_tag = normalize_opt(tag);
                let search_scientific = normalize_opt(scientific);
                let search_common = normalize_opt(common);
                let search_location = normalize_opt(location);
                let search_text = build_search_text(
                    &search_id,
                    search_tag.as_deref(),
                    search_scientific.as_deref(),
                    search_common.as_deref(),
                    search_location.as_deref(),
                );

                let summary = json!({
                    "dataset": id,
                    "sourceId": source_id,
                    "position": position,
                    "tag": tag,
                    "scientificName": scientific,
                    "commonName": common,
                    "location": location,
                });
                let summary_str = serde_json::to_string(&summary)?;
                let canonical_str = serde_json::to_string(tree)?;

                id_hasher.update(source_id.as_bytes());
                id_hasher.update(b"\n");
                content_hasher.update(canonical_str.as_bytes());
                content_hasher.update(b"\n");

                escape_copy_field(id, &mut buffer);
                buffer.push('\t');
                escape_copy_field(release, &mut buffer);
                buffer.push('\t');
                buffer.push_str(&ordinal.to_string());
                buffer.push('\t');
                escape_copy_field(source_id, &mut buffer);
                buffer.push('\t');
                match lon {
                    Some(v) => buffer.push_str(&v.to_string()),
                    None => buffer.push_str(r"\N"),
                }
                buffer.push('\t');
                match lat {
                    Some(v) => buffer.push_str(&v.to_string()),
                    None => buffer.push_str(r"\N"),
                }
                buffer.push('\t');
                escape_copy_field(&search_id, &mut buffer);
                buffer.push('\t');
                push_opt_field(search_tag.as_deref(), &mut buffer);
                buffer.push('\t');
                push_opt_field(search_scientific.as_deref(), &mut buffer);
                buffer.push('\t');
                push_opt_field(search_common.as_deref(), &mut buffer);
                buffer.push('\t');
                push_opt_field(search_location.as_deref(), &mut buffer);
                buffer.push('\t');
                escape_copy_field(&search_text, &mut buffer);
                buffer.push('\t');
                escape_copy_field(&summary_str, &mut buffer);
                buffer.push('\t');
                escape_copy_field(&canonical_str, &mut buffer);
                buffer.push('\n');

                ordinal += 1;

                if buffer.len() >= 512 * 1024 {
                    let chunk = Bytes::from(std::mem::take(&mut buffer));
                    buffer.reserve(512 * 1024);
                    copy_sink.send(chunk).await?;
                }
            }
        }

        if !buffer.is_empty() {
            copy_sink
                .send(Bytes::from(std::mem::take(&mut buffer)))
                .await?;
        }
        copy_sink.finish().await?;

        if ordinal != expected_count || located != expected_located {
            bail!(
                "Count mismatch for {id}/{release}: got {ordinal} ({located} located), expected {expected_count} ({expected_located} located)"
            );
        }

        let dict_sink = tx
            .copy_in(
                "COPY atlas.dictionary (dataset, release, ordinal, value, normalized)
                 FROM STDIN WITH (FORMAT text)",
            )
            .await?;
        futures_util::pin_mut!(dict_sink);
        let mut dict_buf = String::with_capacity(256 * 1024);
        for (idx, value, norm) in &dict_order {
            escape_copy_field(id, &mut dict_buf);
            dict_buf.push('\t');
            escape_copy_field(release, &mut dict_buf);
            dict_buf.push('\t');
            dict_buf.push_str(&idx.to_string());
            dict_buf.push('\t');
            escape_copy_field(value, &mut dict_buf);
            dict_buf.push('\t');
            escape_copy_field(norm, &mut dict_buf);
            dict_buf.push('\n');
            if dict_buf.len() >= 256 * 1024 {
                let chunk = Bytes::from(std::mem::take(&mut dict_buf));
                dict_buf.reserve(256 * 1024);
                dict_sink.send(chunk).await?;
            }
        }
        if !dict_buf.is_empty() {
            dict_sink.send(Bytes::from(dict_buf)).await?;
        }
        dict_sink.finish().await?;

        let identity_sha = hex::encode(id_hasher.finalize());
        let content_sha = hex::encode(content_hasher.finalize());
        tx.execute(
            "UPDATE atlas.releases SET identity_sha256 = $3, content_sha256 = $4
             WHERE dataset = $1 AND release = $2",
            &[&id, &release, &identity_sha, &content_sha],
        )
        .await?;
        tx.execute("SELECT atlas.finish_loading($1, $2)", &[&id, &release])
            .await?;
        if activate {
            tx.execute("SELECT atlas.activate_release($1, $2)", &[&id, &release])
                .await?;
        } else {
            tx.execute("SELECT atlas.validate_release($1, $2)", &[&id, &release])
                .await?;
        }
        tx.commit().await?;

        imported_any = true;
        println!(
            "IMPORTED {id}/{release}: {ordinal} records ({located} located, {} dict) in {:.2}s",
            dict_order.len(),
            started.elapsed().as_secs_f64()
        );
    }

    if imported_any {
        for table in ["atlas.releases", "atlas.records", "atlas.dictionary"] {
            client
                .execute(&format!("VACUUM ANALYZE {table}"), &[])
                .await
                .with_context(|| format!("VACUUM ANALYZE {table} failed"))?;
        }
    }

    println!("Done in {:.2}s", total_started.elapsed().as_secs_f64());
    Ok(())
}
