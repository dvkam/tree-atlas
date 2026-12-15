use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type Bounds = [f64; 4];

pub fn valid_identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 200
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub fn valid_bounds(b: Bounds) -> bool {
    b.iter().all(|v| v.is_finite())
        && b[0] >= -180.0
        && b[2] <= 180.0
        && b[1] >= -90.0
        && b[3] <= 90.0
        && b[0] < b[2]
        && b[1] < b[3]
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryRequest {
    pub dataset: String,
    pub release: String,
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub area: Option<Bounds>,
    pub viewport: Bounds,
    pub zoom: f64,
    #[serde(default)]
    pub offset: i64,
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    30
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Marker {
    Tree {
        tree: Value,
    },
    Cluster {
        id: i32,
        cell: String,
        position: [f64; 2],
        count: i64,
        zoom: i32,
    },
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct QueryResponse {
    pub dataset: String,
    pub release: String,
    pub total: i64,
    pub located_total: i64,
    pub viewport_located_total: i64,
    pub items: Vec<Value>,
    pub markers: Vec<Marker>,
    pub map_aggregated: bool,
    pub spatial_ready: bool,
    pub elapsed_ms: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterMembersRequest {
    pub dataset: String,
    pub release: String,
    #[serde(default)]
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
    pub items: Vec<Value>,
    pub elapsed_ms: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestRequest {
    pub dataset: String,
    pub release: String,
    pub q: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestResponse {
    pub values: Vec<String>,
    pub elapsed_ms: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetailRequest {
    pub dataset: String,
    pub release: String,
    pub source_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetailResponse {
    pub tree: Option<Value>,
    pub elapsed_ms: f64,
}
