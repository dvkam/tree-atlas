use crate::db::{ApiError, AtlasDb};
use crate::types::{
    ClusterMembersRequest, DetailRequest, QueryRequest, SuggestRequest, valid_bounds,
    valid_identifier,
};
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::json;
use std::path::PathBuf;
use std::time::Duration;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::TraceLayer;

#[derive(Clone)]
pub struct AppState {
    pub db: AtlasDb,
    pub enable_stats: bool,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            ApiError::BadRequest(msg) => {
                (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response()
            }
            ApiError::NotFound(msg) => {
                (StatusCode::NOT_FOUND, Json(json!({ "error": msg }))).into_response()
            }
            ApiError::Internal(err) => {
                tracing::error!(error = %err, "internal api error");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({ "error": "database_unavailable" })),
                )
                    .into_response()
            }
        }
    }
}

pub fn build_router(state: AppState, static_dir: Option<PathBuf>) -> Router {
    let api = Router::new()
        .route("/api/health", get(health))
        .route("/api/stats", get(stats))
        .route("/api/v1/manifest", get(manifest))
        .route("/api/v1/datasets/{dataset}/{release}", get(dataset_release))
        .route("/api/v1/query", post(query))
        .route("/api/v1/cluster-members", post(cluster_members))
        .route("/api/v1/suggest", post(suggest))
        .route("/api/v1/detail", post(detail))
        .with_state(state);

    let router = if let Some(dir) = static_dir {
        let index = dir.join("index.html");
        api.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)))
    } else {
        api
    };

    router
        .layer(CompressionLayer::new().br(true).zstd(true).gzip(true))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .layer(TimeoutLayer::with_status_code(
            StatusCode::GATEWAY_TIMEOUT,
            Duration::from_secs(10),
        ))
        .layer(TraceLayer::new_for_http())
}

async fn health(State(state): State<AppState>) -> Result<Json<serde_json::Value>, ApiError> {
    let (version, datasets) = state.db.health().await?;
    Ok(Json(json!({
        "ok": true,
        "postgres": version,
        "datasets": datasets,
    })))
}

async fn stats(State(state): State<AppState>) -> Result<Json<serde_json::Value>, ApiError> {
    if !state.enable_stats {
        return Err(ApiError::NotFound("stats_disabled".into()));
    }
    Ok(Json(state.db.stats_snapshot()))
}

async fn manifest(State(state): State<AppState>) -> Result<Json<serde_json::Value>, ApiError> {
    let manifest = state.db.active_manifest().await?;
    Ok(Json(manifest))
}

async fn dataset_release(
    State(state): State<AppState>,
    Path((dataset, release)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if !valid_identifier(&dataset) || !valid_identifier(&release) {
        return Err(ApiError::BadRequest("invalid_identifier".into()));
    }
    let meta = state.db.require_release(&dataset, &release).await?;
    Ok(Json(meta.dataset_meta))
}

async fn query(
    State(state): State<AppState>,
    Json(req): Json<QueryRequest>,
) -> Result<Json<crate::types::QueryResponse>, ApiError> {
    if !valid_identifier(&req.dataset) || !valid_identifier(&req.release) {
        return Err(ApiError::BadRequest("invalid_identifier".into()));
    }
    if req.q.encode_utf16().count() > 500 {
        return Err(ApiError::BadRequest("query_too_long".into()));
    }
    if !valid_bounds(req.viewport) || req.area.is_some_and(|a| !valid_bounds(a)) {
        return Err(ApiError::BadRequest("invalid_bounds".into()));
    }
    if !req.zoom.is_finite() || !(0.0..=24.0).contains(&req.zoom) {
        return Err(ApiError::BadRequest("invalid_zoom".into()));
    }
    if req.offset < 0 || !(1..=100).contains(&req.limit) {
        return Err(ApiError::BadRequest("invalid_pagination".into()));
    }
    Ok(Json(state.db.query(&req).await?))
}

async fn cluster_members(
    State(state): State<AppState>,
    Json(req): Json<ClusterMembersRequest>,
) -> Result<Json<crate::types::ClusterMembersResponse>, ApiError> {
    if !valid_identifier(&req.dataset) || !valid_identifier(&req.release) {
        return Err(ApiError::BadRequest("invalid_identifier".into()));
    }
    if req.q.encode_utf16().count() > 500 {
        return Err(ApiError::BadRequest("query_too_long".into()));
    }
    if !valid_bounds(req.viewport) || req.area.is_some_and(|a| !valid_bounds(a)) {
        return Err(ApiError::BadRequest("invalid_bounds".into()));
    }
    if !req.zoom.is_finite() || !(0.0..=24.0).contains(&req.zoom) {
        return Err(ApiError::BadRequest("invalid_zoom".into()));
    }
    if req.offset < 0 || !(1..=100).contains(&req.limit) {
        return Err(ApiError::BadRequest("invalid_pagination".into()));
    }
    Ok(Json(state.db.cluster_members(&req).await?))
}

async fn suggest(
    State(state): State<AppState>,
    Json(req): Json<SuggestRequest>,
) -> Result<Json<crate::types::SuggestResponse>, ApiError> {
    if !valid_identifier(&req.dataset) || !valid_identifier(&req.release) {
        return Err(ApiError::BadRequest("invalid_identifier".into()));
    }
    if req.q.encode_utf16().count() > 500 {
        return Err(ApiError::BadRequest("query_too_long".into()));
    }
    Ok(Json(state.db.suggest(&req).await?))
}

async fn detail(
    State(state): State<AppState>,
    Json(req): Json<DetailRequest>,
) -> Result<Json<crate::types::DetailResponse>, ApiError> {
    if !valid_identifier(&req.dataset) || !valid_identifier(&req.release) {
        return Err(ApiError::BadRequest("invalid_identifier".into()));
    }
    if req.source_id.is_empty() || req.source_id.len() > 512 {
        return Err(ApiError::BadRequest("invalid_source_id".into()));
    }
    Ok(Json(state.db.detail(&req).await?))
}
