//! Request and response bodies of the HTTP API.

use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use serde_json::value::RawValue;

pub type Bounds = [f64; 4];

pub fn valid_identifier(value: &str) -> bool {
    crate::release::is_identifier(value)
}

/// `boundsSchema` in `src/domain.ts`.
pub fn valid_bounds(b: Bounds) -> bool {
    b.iter().all(|v| v.is_finite())
        && b[0] >= -180.0
        && b[2] <= 180.0
        && b[1] >= -90.0
        && b[3] <= 90.0
        && b[0] < b[2]
        && b[1] < b[3]
}

/// Stands in for a lone UTF-16 surrogate. JavaScript strings may contain one; Rust strings
/// cannot. Neither can match a record (PostgreSQL text never contains NUL and published text is
/// valid Unicode), so a term with a lone surrogate behaves like the static engine: no results.
pub const UNMATCHABLE: char = '\0';

/// Deserialises a JSON string the way `JSON.parse` does, keeping lone surrogates (as
/// [`UNMATCHABLE`]) instead of rejecting the request.
pub fn js_string<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let raw = <Box<RawValue>>::deserialize(deserializer)?;
    decode_js_string(raw.get()).ok_or_else(|| D::Error::custom("expected a string"))
}

fn decode_js_string(literal: &str) -> Option<String> {
    let inner = literal.strip_prefix('"')?.strip_suffix('"')?;
    let mut units: Vec<u16> = Vec::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            let mut buffer = [0u16; 2];
            units.extend_from_slice(c.encode_utf16(&mut buffer));
            continue;
        }
        let unit = match chars.next()? {
            '"' => 0x22,
            '\\' => 0x5C,
            '/' => 0x2F,
            'b' => 0x08,
            'f' => 0x0C,
            'n' => 0x0A,
            'r' => 0x0D,
            't' => 0x09,
            'u' => {
                let hex: String = chars.by_ref().take(4).collect();
                if hex.len() != 4 {
                    return None;
                }
                u16::from_str_radix(&hex, 16).ok()?
            }
            _ => return None,
        };
        units.push(unit);
    }
    Some(
        char::decode_utf16(units)
            .map(|r| r.unwrap_or(UNMATCHABLE))
            .collect(),
    )
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryRequest {
    pub dataset: String,
    pub release: String,
    #[serde(default, deserialize_with = "js_string")]
    pub q: String,
    #[serde(default)]
    pub area: Option<Bounds>,
    /// The visible map; null when it shows no part of the world (src/viewport.ts), which
    /// gives no markers.
    #[serde(default)]
    pub viewport: Option<Bounds>,
    pub zoom: f64,
    #[serde(default)]
    pub offset: i64,
    #[serde(default = "default_limit")]
    pub limit: i64,
    /// When false, skips map marker binning and omits `markers` from the response so paginated
    /// list requests do not re-fetch or re-transmit unchanged viewport markers.
    #[serde(default = "default_include_markers")]
    pub include_markers: bool,
}

pub fn default_limit() -> i64 {
    30
}

pub fn default_include_markers() -> bool {
    true
}

/// The seven fields shared by a result row and an individual map marker.
/// Their order also determines the serialized JSON field order.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub dataset: String,
    pub source_id: String,
    pub position: Option<[f64; 2]>,
    pub tag: Option<String>,
    pub scientific_name: Option<String>,
    pub common_name: Option<String>,
    pub location: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Marker {
    Tree {
        tree: Summary,
    },
    Cluster {
        id: i32,
        cell: String,
        position: [f64; 2],
        count: i64,
        /// The zoom to try next (at most the closest map zoom, 19).
        zoom: i32,
        /// True when no map zoom separates these records: list them with cluster-members.
        members: bool,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResponse {
    pub dataset: String,
    pub release: String,
    pub total: i64,
    pub located_total: i64,
    pub viewport_located_total: i64,
    pub items: Vec<Summary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub markers: Option<Vec<Marker>>,
    pub map_aggregated: bool,
    pub spatial_ready: bool,
    pub elapsed_ms: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClusterMembersRequest {
    pub dataset: String,
    pub release: String,
    #[serde(default, deserialize_with = "js_string")]
    pub q: String,
    #[serde(default)]
    pub area: Option<Bounds>,
    pub viewport: Bounds,
    pub zoom: f64,
    pub cell: String,
    #[serde(default)]
    pub offset: i64,
    #[serde(default = "default_limit")]
    pub limit: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterMembersResponse {
    pub total: i64,
    pub items: Vec<Summary>,
    pub elapsed_ms: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SuggestRequest {
    pub dataset: String,
    pub release: String,
    #[serde(deserialize_with = "js_string")]
    pub q: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestResponse {
    pub values: Vec<crate::suggest::Suggestion>,
    pub elapsed_ms: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetailRequest {
    pub dataset: String,
    pub release: String,
    #[serde(deserialize_with = "js_string")]
    pub source_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetailResponse {
    pub tree: Option<Value>,
    pub elapsed_ms: f64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_lone_surrogates_as_an_unmatchable_character() {
        let request: SuggestRequest =
            serde_json::from_str(r#"{"dataset":"porto","release":"porto-1","q":"a\ud800b"}"#)
                .unwrap();
        assert_eq!(request.q, "a\0b");
        let request: SuggestRequest =
            serde_json::from_str(r#"{"dataset":"porto","release":"porto-1","q":"🌳 é\n\"\\/"}"#)
                .unwrap();
        assert_eq!(request.q, "🌳 é\n\"\\/");
    }

    #[test]
    fn rejects_non_string_terms() {
        assert!(
            serde_json::from_str::<SuggestRequest>(r#"{"dataset":"a","release":"a-1","q":null}"#)
                .is_err()
        );
        assert!(
            serde_json::from_str::<SuggestRequest>(r#"{"dataset":"a","release":"a-1","q":5}"#)
                .is_err()
        );
    }
}
