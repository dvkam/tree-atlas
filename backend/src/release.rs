//! Reads and validates published static releases (`public/data`) without buffering them.
//!
//! Supported formats, all produced by `scripts/prepare.ts`:
//! - version 1: one flat JSON file `{version: 1, dataset, release, trees: [...]}`;
//! - version 2: a descriptor with a combined index (`columns-v1` byte planes or a JSON compact
//!   index) and 512-record gzip detail shards;
//! - version 3: a descriptor with a text-only index (`text-columns-v1`), a separate exact
//!   float64 geometry asset and detail shards.
//!
//! Every check the browser engine (`src/inventory.ts`) makes before it serves a release is made
//! here too, so the database never holds a release the static site would refuse. In addition the
//! release identity hash is recomputed from the records (see [`crate::jsjson`]).

use crate::jsjson;
use crate::normalize::normalize_text;
use anyhow::{Context, Result, anyhow, bail, ensure};
use flate2::read::GzDecoder;
use serde::de::{self, DeserializeSeed, MapAccess, SeqAccess, Visitor};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, HashMap};
use std::fmt;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};

/// One catalogue entry: `manifest.json` `datasets[i]` or `releases/<r>/dataset.json`.
#[derive(Debug, Clone)]
pub struct DatasetEntry {
    pub meta: Value,
    pub id: String,
    pub release: String,
    pub file: String,
    pub sha256: String,
    pub count: u32,
    pub located_count: Option<u32>,
    pub bounds: [f64; 4],
}

impl DatasetEntry {
    pub fn from_value(meta: Value) -> Result<Self> {
        let text = |key: &str| -> Result<String> {
            meta.get(key)
                .and_then(Value::as_str)
                .map(str::to_owned)
                .with_context(|| format!("dataset entry lacks string `{key}`"))
        };
        let id = text("id")?;
        let release = text("release")?;
        let file = text("file")?;
        let sha256 = text("sha256")?;
        ensure!(is_identifier(&id), "invalid dataset id {id:?}");
        ensure!(
            is_identifier(&release) && release.starts_with(&format!("{id}-")),
            "invalid release id {release:?} for {id}"
        );
        ensure!(
            file == format!("releases/{release}/{id}.json"),
            "unexpected descriptor path {file:?}"
        );
        ensure!(is_sha256(&sha256), "invalid sha256 for {release}");
        let count = meta
            .get("count")
            .and_then(Value::as_u64)
            .filter(|c| *c > 0 && *c <= u64::from(i32::MAX as u32))
            .with_context(|| format!("invalid count for {release}"))? as u32;
        let located_count = match meta.get("locatedCount") {
            None => None,
            Some(v) => Some(
                v.as_u64()
                    .filter(|c| *c <= u64::from(count))
                    .with_context(|| format!("invalid locatedCount for {release}"))?
                    as u32,
            ),
        };
        let bounds =
            bounds_of(meta.get("bounds")).with_context(|| format!("bounds of {release}"))?;
        Ok(Self {
            meta,
            id,
            release,
            file,
            sha256,
            count,
            located_count,
            bounds,
        })
    }
}

pub fn is_identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 80
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn bounds_of(value: Option<&Value>) -> Result<[f64; 4]> {
    let items = value.and_then(Value::as_array).context("missing bounds")?;
    ensure!(items.len() == 4, "bounds need four numbers");
    let mut out = [0.0; 4];
    for (slot, item) in out.iter_mut().zip(items) {
        *slot = item.as_f64().context("bounds must be numbers")?;
    }
    let [w, s, e, n] = out;
    ensure!(
        w >= -180.0 && e <= 180.0 && s >= -90.0 && n <= 90.0 && w < e && s < n,
        "invalid geographic bounds"
    );
    Ok(out)
}

/// `contains` from `src/domain.ts`: inclusive on every edge.
pub fn contains(bounds: [f64; 4], lon: f64, lat: f64) -> bool {
    lon >= bounds[0] && lon <= bounds[2] && lat >= bounds[1] && lat <= bounds[3]
}

pub struct Manifest {
    pub published_at: String,
    pub provenance: String,
    pub datasets: Vec<DatasetEntry>,
}

pub fn read_manifest(data_dir: &Path) -> Result<Manifest> {
    let path = data_dir.join("manifest.json");
    let bytes = std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?;
    let value: Value = serde_json::from_slice(&bytes).context("manifest.json is not JSON")?;
    ensure!(
        value.get("version") == Some(&Value::from(1)),
        "manifest version must be 1"
    );
    let published_at = value
        .get("publishedAt")
        .and_then(Value::as_str)
        .context("manifest lacks publishedAt")?
        .to_owned();
    let provenance = value
        .get("provenance")
        .and_then(Value::as_str)
        .context("manifest lacks provenance")?
        .to_owned();
    let datasets = value
        .get("datasets")
        .and_then(Value::as_array)
        .context("manifest lacks datasets")?
        .iter()
        .cloned()
        .map(DatasetEntry::from_value)
        .collect::<Result<Vec<_>>>()?;
    ensure!(!datasets.is_empty(), "manifest lists no datasets");
    let mut ids = BTreeSet::new();
    for d in &datasets {
        ensure!(
            ids.insert(d.id.clone()),
            "manifest repeats dataset {}",
            d.id
        );
    }
    Ok(Manifest {
        published_at,
        provenance,
        datasets,
    })
}

/// Every `releases/<r>/dataset.json`, sorted by release ID.
pub fn read_release_entries(data_dir: &Path) -> Result<Vec<DatasetEntry>> {
    let mut out = Vec::new();
    let dir = data_dir.join("releases");
    for entry in std::fs::read_dir(&dir).with_context(|| format!("listing {}", dir.display()))? {
        let path = entry?.path().join("dataset.json");
        if !path.is_file() {
            continue;
        }
        let bytes = std::fs::read(&path)?;
        let value: Value = serde_json::from_slice(&bytes)
            .with_context(|| format!("{} is not JSON", path.display()))?;
        out.push(
            DatasetEntry::from_value(value).with_context(|| format!("in {}", path.display()))?,
        );
    }
    out.sort_by(|a, b| a.release.cmp(&b.release));
    Ok(out)
}

/// A validated record, ready to store.
pub struct Record {
    /// Position in the static index: the order of search results.
    pub ordinal: u32,
    pub source_id: String,
    pub position: Option<(f64, f64)>,
    /// Dictionary ordinals of tag, scientific name, common name and location.
    pub refs: [Option<u32>; 4],
    /// The record as the static engine returns it from `detail()`.
    pub canonical: Value,
}

/// What the reader learned about a release once every record has been streamed.
pub struct Loaded {
    pub count: u32,
    pub located: u32,
    pub format_version: u8,
    pub dictionary: Vec<String>,
    /// Little-endian `(lon, lat)` float64 pairs in ordinal order, NaN when unlocated.
    pub geometry: Vec<u8>,
    pub identity_scheme: Option<String>,
    pub id_alphabet: String,
    pub id_max_chars: u32,
    /// Whether detail-shard order equals index order (ordinals come from the index either way).
    pub detail_order_matches_index: bool,
    /// Keys the static engine's schema strips from records (stored stripped as well).
    pub stripped_keys: u64,
}

const STORAGE_VERSIONS: std::ops::RangeInclusive<u32> = 2..=7;

/// The release preparation hash: `sha256(JSON.stringify({normalizationVersion: 2,
/// storageVersion, source}) + JSON.stringify(tree) for every record in published order)`.
/// The storage version is not recorded in the release, so every known one is tried in parallel.
struct IdentityHasher {
    candidates: Vec<(u32, Sha256)>,
}

impl IdentityHasher {
    fn new(provenance: Option<&Value>) -> Option<Self> {
        let source = jsjson::stringify(provenance?);
        let candidates = STORAGE_VERSIONS
            .map(|version| {
                let mut hasher = Sha256::new();
                hasher.update(
                    format!(
                        "{{\"normalizationVersion\":2,\"storageVersion\":{version},\"source\":{source}}}"
                    )
                    .as_bytes(),
                );
                (version, hasher)
            })
            .collect();
        Some(Self { candidates })
    }

    fn update(&mut self, tree: &Value) {
        let text = jsjson::stringify(tree);
        for (_, hasher) in &mut self.candidates {
            hasher.update(text.as_bytes());
        }
    }

    fn finish(self, release: &str, dataset: &str) -> Option<String> {
        let suffix = release.strip_prefix(dataset)?.strip_prefix('-')?;
        self.candidates.into_iter().find_map(|(version, hasher)| {
            let digest = hex::encode(hasher.finalize());
            (digest[..16] == *suffix)
                .then(|| format!("prepare:normalizationVersion=2,storageVersion={version}"))
        })
    }
}

fn sha256_file(path: &Path) -> Result<String> {
    let mut file = File::open(path).with_context(|| format!("opening {}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn asset_path(data_dir: &Path, file: &str) -> Result<PathBuf> {
    // Mirrors the static schema: releases/<name>/<name>.<ext>, so no path can leave data_dir.
    let parts: Vec<&str> = file.split('/').collect();
    ensure!(
        parts.len() == 3
            && parts[0] == "releases"
            && !parts[1].is_empty()
            && parts[1]
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            && parts[2]
                .split_once('.')
                .is_some_and(|(stem, ext)| !stem.is_empty()
                    && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                    && matches!(ext, "bin" | "json")),
        "unsafe asset path {file:?}"
    );
    Ok(data_dir.join(file))
}

/// Reads a hash-pinned asset whole. Only used for assets that are small (descriptors, shards) or
/// that the static engine itself holds whole (indexes, geometry).
fn read_verified(data_dir: &Path, file: &str, sha256: &str) -> Result<Vec<u8>> {
    let path = asset_path(data_dir, file)?;
    let bytes = std::fs::read(&path).with_context(|| format!("reading {}", path.display()))?;
    let actual = hex::encode(Sha256::digest(&bytes));
    ensure!(
        actual == sha256,
        "SHA-256 mismatch for {file}: expected {sha256}, got {actual}"
    );
    Ok(bytes)
}

fn gunzip(bytes: &[u8], what: &str) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    GzDecoder::new(bytes)
        .read_to_end(&mut out)
        .with_context(|| format!("gzip decode failed for {what}"))?;
    Ok(out)
}

#[derive(Debug)]
struct Asset {
    file: String,
    sha256: String,
    count: u32,
    encoding: Option<String>,
}

fn asset_of(value: &Value) -> Result<Asset> {
    let file = value
        .get("file")
        .and_then(Value::as_str)
        .context("asset file")?;
    let sha256 = value
        .get("sha256")
        .and_then(Value::as_str)
        .context("asset sha256")?;
    ensure!(is_sha256(sha256), "invalid asset sha256");
    ensure!(file.ends_with(".bin"), "asset {file} is not a .bin file");
    let count = value
        .get("count")
        .and_then(Value::as_u64)
        .filter(|c| *c > 0 && *c <= u64::from(i32::MAX as u32))
        .context("asset count")? as u32;
    let encoding = match value.get("encoding") {
        None => None,
        Some(v) => Some(v.as_str().context("asset encoding")?.to_owned()),
    };
    Ok(Asset {
        file: file.to_owned(),
        sha256: sha256.to_owned(),
        count,
        encoding,
    })
}

/// The static index: one row per record in result order.
struct Index {
    strings: Vec<String>,
    ids: Vec<String>,
    /// `(lon, lat)` per row, NaN when unlocated.
    coords: Vec<f64>,
    refs: Vec<[i32; 4]>,
    shards: Vec<u32>,
}

fn json_header(bytes: &[u8], text_only: bool) -> Result<(Value, usize)> {
    ensure!(bytes.len() >= 4, "truncated inventory column header");
    let length = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
    ensure!(length <= bytes.len() - 4, "column header exceeds the asset");
    let header: Value = serde_json::from_slice(&bytes[4..4 + length]).context("column header")?;
    let expected = if text_only { 4 } else { 3 };
    ensure!(
        header.get("version") == Some(&Value::from(expected)),
        "unexpected inventory column encoding"
    );
    Ok((header, 4 + length))
}

fn strings_of(value: Option<&Value>, what: &str) -> Result<Vec<String>> {
    value
        .and_then(Value::as_array)
        .with_context(|| format!("missing {what}"))?
        .iter()
        .map(|v| {
            v.as_str()
                .map(str::to_owned)
                .with_context(|| format!("{what} must be strings"))
        })
        .collect()
}

/// `decodeIndexColumns` / `decodeTextColumns` from `src/index-codec.ts`.
fn decode_columns(bytes: &[u8], text_only: bool, dataset: &str, release: &str) -> Result<Index> {
    let (header, mut offset) = json_header(bytes, text_only)?;
    ensure!(
        header.get("dataset").and_then(Value::as_str) == Some(dataset)
            && header.get("release").and_then(Value::as_str) == Some(release),
        "index does not match the catalogue"
    );
    let strings = strings_of(header.get("strings"), "strings")?;
    let ids = strings_of(header.get("ids"), "ids")?;
    ensure!(
        !ids.is_empty() && ids.iter().all(|id| !id.is_empty()),
        "invalid index ids"
    );
    let count = ids.len();
    let row_bytes = if text_only { 20 } else { 36 };
    ensure!(
        bytes.len() == offset + count * row_bytes,
        "inventory column payload length does not match its record count"
    );
    let mut coords = vec![f64::NAN; count * 2];
    let mut refs = vec![[-1i32; 4]; count];
    let mut shards = vec![0u32; count];
    let first = if text_only { 3 } else { 1 };
    for column in first..8 {
        let width = if column < 3 { 8 } else { 4 };
        for i in 0..count {
            let mut lanes = [0u8; 8];
            for (lane, slot) in lanes.iter_mut().enumerate().take(width) {
                *slot = bytes[offset + lane * count + i];
            }
            if column < 3 {
                let value = f64::from_le_bytes(lanes);
                coords[i * 2 + (column - 1)] = value;
            } else {
                let value = i32::from_le_bytes([lanes[0], lanes[1], lanes[2], lanes[3]]);
                ensure!(
                    value >= if column == 7 { 0 } else { -1 },
                    "invalid column reference"
                );
                if column == 7 {
                    shards[i] = value as u32;
                } else {
                    refs[i][column - 3] = value;
                }
            }
        }
        offset += width * count;
    }
    if !text_only {
        for i in 0..count {
            let (lon, lat) = (coords[i * 2], coords[i * 2 + 1]);
            ensure!(
                lon.is_nan() == lat.is_nan(),
                "both coordinates must be present or absent"
            );
            ensure!(
                lon.is_nan() || ((-180.0..=180.0).contains(&lon) && (-90.0..=90.0).contains(&lat)),
                "coordinate out of range"
            );
        }
    }
    Ok(Index {
        strings,
        ids,
        coords,
        refs,
        shards,
    })
}

/// `[sourceId, lon, lat, tag, scientific, common, location, shard]` (`indexRowSchema`).
type CompactRow = (String, Option<f64>, Option<f64>, i64, i64, i64, i64, i64);

/// The JSON compact index (`compactIndexSchema`) of early version-two releases.
fn decode_json_index(bytes: &[u8], dataset: &str, release: &str) -> Result<Index> {
    #[derive(serde::Deserialize)]
    struct Compact {
        version: u8,
        dataset: String,
        release: String,
        strings: Vec<String>,
        rows: Vec<CompactRow>,
    }
    let compact: Compact = serde_json::from_slice(bytes).context("JSON compact index")?;
    ensure!(compact.version == 2, "compact index version must be 2");
    ensure!(
        compact.dataset == dataset && compact.release == release,
        "index does not match the catalogue"
    );
    ensure!(!compact.rows.is_empty(), "empty index");
    let count = compact.rows.len();
    let mut index = Index {
        strings: compact.strings,
        ids: Vec::with_capacity(count),
        coords: Vec::with_capacity(count * 2),
        refs: Vec::with_capacity(count),
        shards: Vec::with_capacity(count),
    };
    for (id, lon, lat, t, s, c, l, shard) in compact.rows {
        ensure!(!id.is_empty(), "empty source id");
        ensure!(
            lon.is_some() == lat.is_some(),
            "both coordinates must be present or absent"
        );
        if let (Some(lon), Some(lat)) = (lon, lat) {
            ensure!(
                (-180.0..=180.0).contains(&lon) && (-90.0..=90.0).contains(&lat),
                "coordinate out of range"
            );
        }
        let mut refs = [0i32; 4];
        for (slot, value) in refs.iter_mut().zip([t, s, c, l]) {
            ensure!(
                (-1..=i64::from(i32::MAX)).contains(&value),
                "invalid dictionary reference"
            );
            *slot = value as i32;
        }
        ensure!(
            (0..=i64::from(i32::MAX)).contains(&shard),
            "invalid shard reference"
        );
        index.ids.push(id);
        index.coords.push(lon.unwrap_or(f64::NAN));
        index.coords.push(lat.unwrap_or(f64::NAN));
        index.refs.push(refs);
        index.shards.push(shard as u32);
    }
    Ok(index)
}

/// Decodes `geometry.bin`: two columns of float64 byte planes (`scripts/pack.ts`).
fn decode_geometry(bytes: &[u8], count: usize) -> Result<Vec<f64>> {
    ensure!(bytes.len() == count * 16, "invalid geometry length");
    let mut coords = vec![0.0; count * 2];
    for column in 0..2 {
        for i in 0..count {
            let mut lanes = [0u8; 8];
            for (lane, slot) in lanes.iter_mut().enumerate() {
                *slot = bytes[column * count * 8 + lane * count + i];
            }
            coords[i * 2 + column] = f64::from_le_bytes(lanes);
        }
    }
    Ok(coords)
}

/// Checks the subset of `treeSchema` (`src/domain.ts`) the browser enforces before showing a
/// record, and strips keys the schema does not know, as zod's default object parsing does.
fn check_tree(tree: &mut Value, dataset: &str, stripped: &mut u64) -> Result<()> {
    const KEYS: &[&str] = &[
        "dataset",
        "sourceId",
        "idScope",
        "position",
        "tag",
        "scientificName",
        "commonName",
        "location",
        "height",
        "crown",
        "circumference",
        "plantingYear",
        "plantingEstimated",
        "age",
        "observedAt",
        "status",
        "diameterAtBreastHeight",
        "sourceStatus",
        "qualityNotes",
    ];
    let object = tree.as_object_mut().context("record is not an object")?;
    let before = object.len();
    object.retain(|key, _| KEYS.contains(&key.as_str()));
    *stripped += (before - object.len()) as u64;
    let str_or_null = |object: &Map<String, Value>, key: &str| -> Result<()> {
        match object.get(key) {
            Some(Value::String(_) | Value::Null) => Ok(()),
            _ => Err(anyhow!("record field {key} must be a string or null")),
        }
    };
    ensure!(
        object.get("dataset").and_then(Value::as_str) == Some(dataset),
        "record belongs to another dataset"
    );
    ensure!(
        object
            .get("sourceId")
            .and_then(Value::as_str)
            .is_some_and(|id| !id.is_empty()),
        "record sourceId must be a non-empty string"
    );
    ensure!(
        matches!(
            object.get("idScope").and_then(Value::as_str),
            Some("stable" | "release")
        ),
        "invalid idScope"
    );
    match object.get("position") {
        Some(Value::Null) => {}
        Some(Value::Array(pair)) if pair.len() == 2 => {
            let lon = pair[0].as_f64().context("longitude must be a number")?;
            let lat = pair[1].as_f64().context("latitude must be a number")?;
            ensure!(
                (-180.0..=180.0).contains(&lon) && (-90.0..=90.0).contains(&lat),
                "position out of range"
            );
        }
        _ => bail!("invalid position"),
    }
    for key in [
        "tag",
        "scientificName",
        "commonName",
        "location",
        "age",
        "observedAt",
    ] {
        str_or_null(object, key)?;
    }
    for key in ["height", "crown", "circumference"] {
        let measurement = object
            .get_mut(key)
            .and_then(Value::as_object_mut)
            .with_context(|| format!("{key} must be a measurement"))?;
        let kind = measurement
            .get("kind")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        let allowed: &[&str] = match kind.as_str() {
            "unknown" => &["kind"],
            "value" | "over" => &["kind", "value", "unit"],
            "range" => &["kind", "min", "max", "unit"],
            _ => bail!("invalid {key} kind"),
        };
        let before = measurement.len();
        measurement.retain(|k, _| allowed.contains(&k.as_str()));
        *stripped += (before - measurement.len()) as u64;
        if kind != "unknown" {
            ensure!(
                matches!(
                    measurement.get("unit").and_then(Value::as_str),
                    Some("m" | "cm")
                ),
                "invalid {key} unit"
            );
        }
        let number = |k: &str| measurement.get(k).and_then(Value::as_f64);
        match kind.as_str() {
            "value" | "over" => ensure!(number("value").is_some_and(|v| v > 0.0), "invalid {key}"),
            "range" => ensure!(
                number("min").is_some_and(|v| v >= 0.0)
                    && number("max").is_some_and(|v| v > 0.0)
                    && number("min") <= number("max"),
                "invalid {key} range"
            ),
            _ => {}
        }
    }
    match object.get("plantingYear") {
        Some(Value::Null) => {}
        Some(v) => ensure!(
            v.as_i64().is_some_and(|y| (1000..=2200).contains(&y)),
            "invalid plantingYear"
        ),
        None => bail!("missing plantingYear"),
    }
    ensure!(
        object
            .get("plantingEstimated")
            .is_some_and(Value::is_boolean),
        "invalid plantingEstimated"
    );
    ensure!(
        matches!(
            object.get("status").and_then(Value::as_str),
            Some("existing" | "removed" | "unknown")
        ),
        "invalid status"
    );
    for key in ["sourceStatus", "diameterAtBreastHeight"] {
        let Some(status) = object.get(key) else {
            continue;
        };
        ensure!(
            status.as_str().is_some_and(|s| !s.is_empty()),
            "{key} must be a non-empty string"
        );
    }
    if let Some(notes) = object.get("qualityNotes") {
        ensure!(
            notes
                .as_array()
                .is_some_and(|n| n.iter().all(Value::is_string)),
            "qualityNotes must be strings"
        );
    }
    Ok(())
}

fn position_of(tree: &Value) -> Option<(f64, f64)> {
    let pair = tree.get("position")?.as_array()?;
    Some((pair[0].as_f64()?, pair[1].as_f64()?))
}

fn same_bits(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits()
}

/// Streams the release behind `entry`, validating it completely, and hands each record to
/// `emit` as soon as it is checked. Memory is bounded by the index (as in the browser) and one
/// detail shard, never by the whole release.
pub fn stream_release(
    data_dir: &Path,
    entry: &DatasetEntry,
    emit: &mut dyn FnMut(Record) -> Result<()>,
) -> Result<Loaded> {
    let provenance_path = data_dir
        .join("releases")
        .join(&entry.release)
        .join("provenance.json");
    let provenance: Option<Value> = match std::fs::read(&provenance_path) {
        Ok(bytes) => Some(serde_json::from_slice(&bytes).context("provenance.json is not JSON")?),
        Err(_) => None,
    };
    let descriptor_path = asset_path(data_dir, &entry.file)?;
    let actual = sha256_file(&descriptor_path)?;
    ensure!(
        actual == entry.sha256,
        "SHA-256 mismatch for {}: expected {}, got {actual}",
        entry.file,
        entry.sha256
    );

    // A version-one release is the descriptor file itself; stream its `trees` array.
    let mut flat = FlatState::new(entry);
    let reader = BufReader::with_capacity(1 << 20, File::open(&descriptor_path)?);
    let mut deserializer = serde_json::Deserializer::from_reader(reader);
    let top = TopLevel {
        on_tree: &mut |tree: Value| flat.accept(tree, emit),
    }
    .deserialize(&mut deserializer)
    .map_err(|e| anyhow!("{}: {e}", entry.file))?;
    deserializer
        .end()
        .map_err(|e| anyhow!("{}: {e}", entry.file))?;

    if top.trees_seen {
        ensure!(
            top.fields.get("version") == Some(&Value::from(1)),
            "flat release version must be 1"
        );
        ensure!(
            top.fields.get("dataset").and_then(Value::as_str) == Some(entry.id.as_str())
                && top.fields.get("release").and_then(Value::as_str)
                    == Some(entry.release.as_str()),
            "release does not match the catalogue"
        );
        return flat.finish();
    }
    read_sharded(data_dir, entry, &top.fields, provenance.as_ref(), emit)
}

struct FlatState<'a> {
    entry: &'a DatasetEntry,
    ordinal: u32,
    located: u32,
    seen: std::collections::HashSet<String>,
    lookup: HashMap<String, u32>,
    strings: Vec<String>,
    geometry: Vec<u8>,
    alphabet: BTreeSet<char>,
    id_max_chars: u32,
    stripped: u64,
}

impl<'a> FlatState<'a> {
    fn new(entry: &'a DatasetEntry) -> Self {
        Self {
            entry,
            ordinal: 0,
            located: 0,
            seen: Default::default(),
            lookup: HashMap::new(),
            strings: Vec::new(),
            geometry: Vec::new(),
            alphabet: BTreeSet::new(),
            id_max_chars: 0,
            stripped: 0,
        }
    }

    fn intern(&mut self, value: Option<&str>) -> Option<u32> {
        let value = value?;
        if let Some(code) = self.lookup.get(value) {
            return Some(*code);
        }
        let code = self.strings.len() as u32;
        self.strings.push(value.to_owned());
        self.lookup.insert(value.to_owned(), code);
        Some(code)
    }

    fn accept(
        &mut self,
        mut tree: Value,
        emit: &mut dyn FnMut(Record) -> Result<()>,
    ) -> Result<()> {
        check_tree(&mut tree, &self.entry.id, &mut self.stripped)?;
        let source_id = tree["sourceId"].as_str().unwrap_or_default().to_owned();
        ensure!(
            self.seen.insert(source_id.clone()),
            "duplicate record {source_id}"
        );
        let position = position_of(&tree);
        if let Some((lon, lat)) = position {
            ensure!(
                contains(self.entry.bounds, lon, lat),
                "record {source_id} lies outside bounds"
            );
            self.located += 1;
        }
        // compactLegacy interns tag, scientific, common and location in this order.
        let refs = [
            self.intern(tree["tag"].as_str()),
            self.intern(tree["scientificName"].as_str()),
            self.intern(tree["commonName"].as_str()),
            self.intern(tree["location"].as_str()),
        ];
        let (lon, lat) = position.unwrap_or((f64::NAN, f64::NAN));
        self.geometry.extend_from_slice(&lon.to_le_bytes());
        self.geometry.extend_from_slice(&lat.to_le_bytes());
        note_id(&source_id, &mut self.alphabet, &mut self.id_max_chars);
        emit(Record {
            ordinal: self.ordinal,
            source_id,
            position,
            refs,
            canonical: tree,
        })?;
        self.ordinal += 1;
        Ok(())
    }

    fn finish(self) -> Result<Loaded> {
        ensure!(
            self.ordinal == self.entry.count,
            "release does not match the catalogue count"
        );
        if let Some(located) = self.entry.located_count {
            ensure!(
                self.located == located,
                "located count does not match the catalogue"
            );
        }
        Ok(Loaded {
            count: self.ordinal,
            located: self.located,
            format_version: 1,
            dictionary: self.strings,
            geometry: self.geometry,
            // Version-one releases predate the reproducible identity hash.
            identity_scheme: None,
            id_alphabet: self.alphabet.into_iter().collect(),
            id_max_chars: self.id_max_chars,
            detail_order_matches_index: true,
            stripped_keys: self.stripped,
        })
    }
}

fn note_id(source_id: &str, alphabet: &mut BTreeSet<char>, max_chars: &mut u32) {
    let normalized = normalize_text(source_id);
    let mut chars = 0u32;
    for c in normalized.chars() {
        alphabet.insert(c);
        chars += 1;
    }
    *max_chars = (*max_chars).max(chars);
}

fn read_sharded(
    data_dir: &Path,
    entry: &DatasetEntry,
    descriptor: &Map<String, Value>,
    provenance: Option<&Value>,
    emit: &mut dyn FnMut(Record) -> Result<()>,
) -> Result<Loaded> {
    let version = descriptor
        .get("version")
        .and_then(Value::as_u64)
        .context("descriptor version")?;
    ensure!(
        version == 2 || version == 3,
        "unsupported descriptor version {version}"
    );
    ensure!(
        descriptor.get("dataset").and_then(Value::as_str) == Some(entry.id.as_str())
            && descriptor.get("release").and_then(Value::as_str) == Some(entry.release.as_str()),
        "descriptor does not match the catalogue"
    );
    let split = version == 3;
    let index_asset = asset_of(descriptor.get("index").context("descriptor index")?)?;
    let geometry_asset = descriptor.get("geometry").map(asset_of).transpose()?;
    ensure!(
        split == geometry_asset.is_some(),
        "invalid geometry descriptor"
    );
    let details = descriptor
        .get("details")
        .and_then(Value::as_array)
        .context("descriptor details")?
        .iter()
        .map(asset_of)
        .collect::<Result<Vec<_>>>()?;
    ensure!(!details.is_empty(), "descriptor lists no detail shards");
    let mut files = BTreeSet::new();
    for file in std::iter::once(&index_asset.file)
        .chain(geometry_asset.iter().map(|a| &a.file))
        .chain(details.iter().map(|a| &a.file))
    {
        ensure!(
            files.insert(file.clone()),
            "duplicate inventory asset path {file}"
        );
    }

    let packed = gunzip(
        &read_verified(data_dir, &index_asset.file, &index_asset.sha256)?,
        &index_asset.file,
    )?;
    let mut index = match (split, index_asset.encoding.as_deref()) {
        (true, Some("text-columns-v1")) => {
            decode_columns(&packed, true, &entry.id, &entry.release)?
        }
        (false, Some("columns-v1")) => decode_columns(&packed, false, &entry.id, &entry.release)?,
        (false, None) => decode_json_index(&packed, &entry.id, &entry.release)?,
        (_, encoding) => bail!("unsupported index encoding {encoding:?}"),
    };
    drop(packed);
    let count = index.ids.len();

    // validateIndex() in src/inventory.ts.
    ensure!(
        count == entry.count as usize
            && index_asset.count as usize == count
            && details.iter().map(|d| d.count as usize).sum::<usize>() == count,
        "index does not match the catalogue"
    );
    let mut rows: HashMap<&str, u32> = HashMap::with_capacity(count);
    let mut shard_counts = vec![0u32; details.len()];
    let mut alphabet = BTreeSet::new();
    let mut id_max_chars = 0;
    for i in 0..count {
        let id = index.ids[i].as_str();
        ensure!(
            rows.insert(id, i as u32).is_none(),
            "duplicate inventory index record {id}"
        );
        let (lon, lat) = (index.coords[i * 2], index.coords[i * 2 + 1]);
        ensure!(
            lon.is_nan() || contains(entry.bounds, lon, lat),
            "index record {id} lies outside bounds"
        );
        for reference in index.refs[i] {
            ensure!(
                reference == -1 || (reference >= 0 && (reference as usize) < index.strings.len()),
                "invalid inventory dictionary reference"
            );
        }
        let shard = index.shards[i] as usize;
        ensure!(shard < details.len(), "invalid detail shard reference");
        shard_counts[shard] += 1;
        note_id(id, &mut alphabet, &mut id_max_chars);
    }
    ensure!(
        details
            .iter()
            .zip(&shard_counts)
            .all(|(d, c)| d.count == *c),
        "detail shard counts do not match the index"
    );

    if split {
        // The text index carries no coordinates; they come from the geometry asset.
        ensure!(
            index.coords.iter().all(|v| v.is_nan()),
            "invalid complete text index"
        );
        let asset = geometry_asset.as_ref().context("missing geometry asset")?;
        ensure!(
            asset.count as usize == count,
            "geometry does not match the catalogue"
        );
        let bytes = gunzip(
            &read_verified(data_dir, &asset.file, &asset.sha256)?,
            &asset.file,
        )?;
        index.coords = decode_geometry(&bytes, count)?;
        for i in 0..count {
            let (lon, lat) = (index.coords[i * 2], index.coords[i * 2 + 1]);
            ensure!(lon.is_nan() == lat.is_nan(), "invalid geometry coordinates");
            ensure!(
                lon.is_nan()
                    || (lon.is_finite() && lat.is_finite() && contains(entry.bounds, lon, lat)),
                "geometry lies outside catalogue bounds"
            );
        }
    }
    let located = (0..count).filter(|i| !index.coords[i * 2].is_nan()).count() as u32;
    if let Some(expected) = entry.located_count {
        ensure!(
            located == expected,
            "located count {located} does not match the catalogue ({expected})"
        );
    }

    let mut identity = IdentityHasher::new(provenance);
    let mut seen = vec![false; count];
    let mut previous: Option<u32> = None;
    let mut in_order = true;
    let mut stripped = 0;
    for (shard, asset) in details.iter().enumerate() {
        let bytes = gunzip(
            &read_verified(data_dir, &asset.file, &asset.sha256)?,
            &asset.file,
        )?;
        let mut page: Map<String, Value> = serde_json::from_slice(&bytes)
            .with_context(|| format!("invalid JSON in {}", asset.file))?;
        drop(bytes);
        ensure!(
            page.get("version") == Some(&Value::from(1))
                && page.get("dataset").and_then(Value::as_str) == Some(entry.id.as_str())
                && page.get("release").and_then(Value::as_str) == Some(entry.release.as_str()),
            "detail shard {} does not match the catalogue",
            asset.file
        );
        let Some(Value::Array(trees)) = page.remove("trees") else {
            bail!("detail shard {} has no trees", asset.file);
        };
        ensure!(
            trees.len() == asset.count as usize,
            "detail shard {} count mismatch",
            asset.file
        );
        for mut tree in trees {
            if let Some(identity) = identity.as_mut() {
                identity.update(&tree);
            }
            check_tree(&mut tree, &entry.id, &mut stripped)
                .with_context(|| format!("in {}", asset.file))?;
            let source_id = tree["sourceId"].as_str().unwrap_or_default().to_owned();
            let ordinal = *rows
                .get(source_id.as_str())
                .with_context(|| format!("detail record {source_id} is not in the index"))?;
            let row = ordinal as usize;
            ensure!(
                index.shards[row] as usize == shard && !seen[row],
                "detail record {source_id} does not match its index"
            );
            seen[row] = true;
            let mut refs = [None; 4];
            for (slot, (key, reference)) in refs.iter_mut().zip(
                ["tag", "scientificName", "commonName", "location"]
                    .into_iter()
                    .zip(index.refs[row]),
            ) {
                let expected = (reference >= 0).then(|| index.strings[reference as usize].as_str());
                ensure!(
                    tree[key].as_str() == expected,
                    "detail record {source_id} {key} does not match its index"
                );
                *slot = (reference >= 0).then_some(reference as u32);
            }
            let (lon, lat) = (index.coords[row * 2], index.coords[row * 2 + 1]);
            let position = position_of(&tree);
            match position {
                None => ensure!(lon.is_nan(), "detail record {source_id} lacks its position"),
                Some((tlon, tlat)) => ensure!(
                    same_bits(tlon, lon) && same_bits(tlat, lat),
                    "detail record {source_id} position does not match exact geometry"
                ),
            }
            if previous.is_some_and(|p| p + 1 != ordinal) || (previous.is_none() && ordinal != 0) {
                in_order = false;
            }
            previous = Some(ordinal);
            emit(Record {
                ordinal,
                source_id,
                position,
                refs,
                canonical: tree,
            })?;
        }
    }
    ensure!(
        seen.iter().all(|s| *s),
        "some index records have no detail record"
    );

    let identity_scheme = identity.and_then(|h| h.finish(&entry.release, &entry.id));
    let mut geometry = Vec::with_capacity(count * 16);
    for value in &index.coords {
        geometry.extend_from_slice(&value.to_le_bytes());
    }
    Ok(Loaded {
        count: count as u32,
        located,
        format_version: version as u8,
        dictionary: index.strings,
        geometry,
        identity_scheme,
        id_alphabet: alphabet.into_iter().collect(),
        id_max_chars,
        detail_order_matches_index: in_order,
        stripped_keys: stripped,
    })
}

/// Top-level object of a descriptor or a version-one release. `trees` is streamed element by
/// element to `on_tree`; every other key is kept.
struct TopLevel<'a> {
    on_tree: &'a mut dyn FnMut(Value) -> Result<()>,
}

struct TopFields {
    fields: Map<String, Value>,
    trees_seen: bool,
}

impl<'de> DeserializeSeed<'de> for TopLevel<'_> {
    type Value = TopFields;
    fn deserialize<D: de::Deserializer<'de>>(self, deserializer: D) -> Result<TopFields, D::Error> {
        deserializer.deserialize_map(self)
    }
}

impl<'de> Visitor<'de> for TopLevel<'_> {
    type Value = TopFields;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a release descriptor object")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<TopFields, A::Error> {
        let mut out = TopFields {
            fields: Map::new(),
            trees_seen: false,
        };
        while let Some(key) = map.next_key::<String>()? {
            if key == "trees" {
                map.next_value_seed(Trees {
                    on_tree: &mut *self.on_tree,
                })?;
                out.trees_seen = true;
            } else {
                let value: Value = map.next_value()?;
                out.fields.insert(key, value);
            }
        }
        Ok(out)
    }
}

struct Trees<'a> {
    on_tree: &'a mut dyn FnMut(Value) -> Result<()>,
}

impl<'de> DeserializeSeed<'de> for Trees<'_> {
    type Value = ();
    fn deserialize<D: de::Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        deserializer.deserialize_seq(self)
    }
}

impl<'de> Visitor<'de> for Trees<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("an array of records")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
        while let Some(tree) = seq.next_element::<Value>()? {
            (self.on_tree)(tree).map_err(|e| de::Error::custom(format!("{e:#}")))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_paths_outside_the_data_directory() {
        let dir = Path::new("/data");
        assert!(asset_path(dir, "releases/porto-1/detail-0.bin").is_ok());
        assert!(asset_path(dir, "releases/../etc/passwd.bin").is_err());
        assert!(asset_path(dir, "releases/a/b/c.bin").is_err());
        assert!(asset_path(dir, "/etc/passwd").is_err());
    }

    #[test]
    fn decodes_geometry_byte_planes() {
        let values = [
            -8.642120796209921f64,
            41.171260593805364,
            f64::NAN,
            f64::NAN,
        ];
        // Two rows: lon plane then lat plane, each as 8 byte lanes of `count` bytes.
        let count = 2;
        let mut bytes = vec![0u8; count * 16];
        for column in 0..2 {
            for i in 0..count {
                let le = values[i * 2 + column].to_le_bytes();
                for lane in 0..8 {
                    bytes[column * count * 8 + lane * count + i] = le[lane];
                }
            }
        }
        let decoded = decode_geometry(&bytes, count).unwrap();
        assert_eq!(decoded[1].to_bits(), 41.171260593805364f64.to_bits());
        assert!(decoded[2].is_nan() && decoded[3].is_nan());
    }
}
