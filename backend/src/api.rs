//! HTTP routes, error bodies, caching headers, timeouts and optional static file serving.

use crate::db::{ApiError, AtlasDb};
use crate::normalize::utf16_len;
use crate::startup::{Readiness, ReadinessFlag};
use crate::types::{
    Bounds, ClusterMembersRequest, DetailRequest, QueryRequest, SuggestRequest,
    default_include_markers, default_limit, valid_bounds, valid_identifier,
};
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, FromRequest, Path, Query, Request, State};
use axum::http::header::{
    ACCEPT_ENCODING, ACCESS_CONTROL_EXPOSE_HEADERS, CACHE_CONTROL, CONTENT_TYPE, ETAG,
    IF_NONE_MATCH, RETRY_AFTER, VARY,
};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get};
use axum::{Json, Router};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::compression::CompressionLayer;
use tower_http::compression::predicate::{DefaultPredicate, NotForContentType, Predicate};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::Level;

/// Release-scoped responses never change: releases are immutable.
/// Content-addressed static files (hashed asset names, release directories): never change.
const IMMUTABLE: &str = "public, max-age=31536000, immutable";
/// Release-scoped API answers. The content of a release never changes, but a release can be
/// retired (atlas.retire_release), after which the origin answers 404. Shared caches may keep a
/// retired release's answers for at most a day, plus an hour while they revalidate.
const RELEASE: &str = "public, max-age=86400, stale-while-revalidate=3600";
const MANIFEST: &str = "public, max-age=60, must-revalidate";
const NO_STORE: &str = "no-store";
/// Largest accepted request body. The biggest valid request is far below this.
const BODY_LIMIT: usize = 64 * 1024;

#[derive(Clone)]
pub struct AppState {
    pub db: AtlasDb,
    pub enable_stats: bool,
    /// Whether the database's schema has been verified (see `startup`).
    pub readiness: Arc<ReadinessFlag>,
}

#[derive(Clone, Debug)]
pub struct HttpSettings {
    pub request_timeout: Duration,
    pub compression: bool,
    pub static_dir: Option<PathBuf>,
    pub archive_dir: Option<PathBuf>,
}

impl Default for HttpSettings {
    fn default() -> Self {
        Self {
            request_timeout: Duration::from_secs(10),
            compression: true,
            static_dir: None,
            archive_dir: None,
        }
    }
}

fn error_body(status: StatusCode, code: &str, message: &str) -> Response {
    let mut response = (
        status,
        Json(json!({ "error": { "code": code, "message": message } })),
    )
        .into_response();
    let headers = response.headers_mut();
    headers.insert(CACHE_CONTROL, HeaderValue::from_static(NO_STORE));
    if status == StatusCode::SERVICE_UNAVAILABLE {
        headers.insert(RETRY_AFTER, HeaderValue::from_static("1"));
    }
    response
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            ApiError::BadRequest(code, message) => {
                error_body(StatusCode::BAD_REQUEST, code, &message)
            }
            ApiError::NotFound(code, message) => error_body(StatusCode::NOT_FOUND, code, &message),
            ApiError::Overloaded(code, message) => {
                tracing::warn!(code, "request shed");
                error_body(StatusCode::SERVICE_UNAVAILABLE, code, &message)
            }
            ApiError::Unavailable(detail) => {
                tracing::error!(error = %detail, "database error");
                error_body(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "database_unavailable",
                    "The database is unavailable. Try again shortly.",
                )
            }
        }
    }
}

fn bad(code: &'static str, message: &str) -> ApiError {
    ApiError::BadRequest(code, message.to_owned())
}

/// JSON body extractor whose failures are JSON error bodies, like every other error.
pub struct ApiJson<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned> FromRequest<S> for ApiJson<T> {
    type Rejection = Response;
    async fn from_request(request: Request, state: &S) -> Result<Self, Response> {
        let bytes = Bytes::from_request(request, state)
            .await
            .map_err(|rejection| {
                let status = rejection.status();
                if status == StatusCode::PAYLOAD_TOO_LARGE {
                    error_body(
                        status,
                        "payload_too_large",
                        "The request body is too large.",
                    )
                } else {
                    error_body(status, "invalid_body", &rejection.body_text())
                }
            })?;
        serde_json::from_slice(&bytes)
            .map(ApiJson)
            .map_err(|e| error_body(StatusCode::BAD_REQUEST, "invalid_json", &e.to_string()))
    }
}

/// JSON response with an explicit `Cache-Control`.
fn cached<T: serde::Serialize>(value: &T, cache_control: &'static str) -> Response {
    let mut response = Json(value).into_response();
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static(cache_control));
    response
}

fn etag_matches(if_none_match: &str, etag: &str) -> bool {
    let trimmed = if_none_match.trim();
    if trimmed == "*" {
        return true;
    }
    let bare = etag.strip_prefix("W/").unwrap_or(etag);
    trimmed.split(',').any(|candidate| {
        let token = candidate.trim();
        token.strip_prefix("W/").unwrap_or(token) == bare
    })
}

/// Deterministic JSON response with weak `ETag` (`W/"..."`) and `If-None-Match` (`304 Not Modified`).
/// Uses a weak validator because `CompressionLayer` may serve different content-encoded bytes
/// (`br`/`zstd`/`gzip`) for the same semantic JSON payload (RFC 9110 §8.8.3.3).
fn cached_with_etag<T: serde::Serialize>(
    request_headers: &HeaderMap,
    value: &T,
    cache_control: &'static str,
) -> Response {
    let Ok(body) = serde_json::to_vec(value) else {
        return error_body(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal_error",
            "Failed to serialize response.",
        );
    };
    let digest = Sha256::digest(&body);
    let etag = format!("W/\"{}\"", hex::encode(&digest[..16]));
    let etag_header = HeaderValue::from_str(&etag).expect("hex ETag is valid ASCII");
    let mut response = if request_headers
        .get_all(IF_NONE_MATCH)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .any(|raw| etag_matches(raw, &etag))
    {
        // A 304 may only advertise the length of the encoded 200 response. An empty
        // stream has no exact size hint, so axum will not invent Content-Length: 0.
        let empty = futures_util::stream::empty::<Result<Bytes, std::convert::Infallible>>();
        let mut response = Response::new(Body::from_stream(empty));
        *response.status_mut() = StatusCode::NOT_MODIFIED;
        response
    } else {
        let mut response = Response::new(Body::from(body));
        response
            .headers_mut()
            .insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        response
    };
    let headers = response.headers_mut();
    // CompressionLayer skips 304 responses. Keep the same cache key as the 200.
    headers.insert(VARY, ACCEPT_ENCODING.into());
    // Only responses with a validator need to expose one to cross-origin clients.
    headers.insert(ACCESS_CONTROL_EXPOSE_HEADERS, ETAG.into());
    headers.insert(ETAG, etag_header);
    headers.insert(CACHE_CONTROL, HeaderValue::from_static(cache_control));
    response
}

fn check_release(dataset: &str, release: &str) -> Result<(), ApiError> {
    if valid_identifier(dataset) && valid_identifier(release) {
        Ok(())
    } else {
        Err(bad(
            "invalid_identifier",
            "Invalid dataset or release identifier.",
        ))
    }
}

fn check_term(q: &str) -> Result<(), ApiError> {
    if utf16_len(q) > 500 {
        return Err(bad(
            "query_too_long",
            "The search text is longer than 500 characters.",
        ));
    }
    Ok(())
}

fn check_map(
    viewport: Option<Bounds>,
    area: Option<Bounds>,
    zoom: f64,
    offset: i64,
    limit: i64,
) -> Result<(), ApiError> {
    if viewport.is_some_and(|v| !valid_bounds(v)) || area.is_some_and(|a| !valid_bounds(a)) {
        return Err(bad(
            "invalid_bounds",
            "Bounds must be [west, south, east, north] within the world.",
        ));
    }
    if !zoom.is_finite() || !(0.0..=24.0).contains(&zoom) {
        return Err(bad("invalid_zoom", "Zoom must be between 0 and 24."));
    }
    if offset < 0 || !(1..=100).contains(&limit) {
        return Err(bad(
            "invalid_pagination",
            "Offset must be 0 or more and limit 1 to 100.",
        ));
    }
    Ok(())
}

pub fn build_router(state: AppState, http: &HttpSettings) -> Router {
    let api = Router::new()
        .route("/api/health/live", get(live))
        .route("/api/health", get(health))
        .route("/api/stats", get(stats))
        .route("/api/v1/manifest", get(manifest))
        .route("/api/v1/datasets/{dataset}/{release}", get(dataset_release))
        .route(
            "/api/v1/datasets/{dataset}/{release}/trees/{source_id}",
            get(detail_get),
        )
        .route("/api/v1/query", get(query_get).post(query_post))
        .route("/api/v1/suggest", get(suggest_get).post(suggest_post))
        .route("/api/v1/detail", axum::routing::post(detail_post))
        .route(
            "/api/v1/cluster-members",
            axum::routing::post(cluster_members),
        )
        .route("/api", any(api_not_found))
        .route("/api/{*rest}", any(api_not_found))
        .method_not_allowed_fallback(method_not_allowed)
        .layer(middleware::from_fn_with_state(
            state.readiness.clone(),
            require_verified_schema,
        ))
        .with_state(state)
        .layer(DefaultBodyLimit::max(BODY_LIMIT));

    let router = match &http.static_dir {
        Some(dir) => {
            let data = ServeDir::new(dir.join("data")).fallback(any(data_not_found).with_state(()));
            let site = ServeDir::new(dir).fallback(ServeFile::new(dir.join("index.html")));
            // Only fingerprinted app assets have build-time sidecars. Keep the mutable
            // catalogue, the SPA entry point and the release archive on their original paths.
            let bundles = ServeDir::new(dir.join("assets"));
            let bundles = if http.compression {
                bundles.precompressed_br().precompressed_gzip()
            } else {
                bundles
            };
            // The archive cannot shadow the app manifest, profiles, API or SPA.
            let mut assets = Router::new().fallback_service(data);
            if let Some(archive) = &http.archive_dir {
                for part in ["releases", "provenance", "accelerators"] {
                    assets = assets.nest_service(
                        &format!("/{part}"),
                        ServeDir::new(archive.join(part))
                            .fallback(any(data_not_found).with_state(())),
                    );
                }
            }
            api.nest("/data", assets)
                .nest_service("/assets", bundles)
                .fallback_service(site)
                .layer(middleware::from_fn(static_cache_headers))
        }
        None => api.fallback(api_not_found),
    };

    let router = router
        .layer(catch_panics())
        .layer(middleware::from_fn_with_state(
            http.request_timeout,
            request_timeout,
        ))
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods([Method::GET, Method::POST])
                .allow_headers([CONTENT_TYPE, IF_NONE_MATCH])
                .max_age(Duration::from_secs(3600)),
        );
    let router = if http.compression {
        // Release assets (.bin) are already gzip; compressing them again wastes CPU.
        let predicate = DefaultPredicate::new()
            .and(NotForContentType::const_new("application/octet-stream"))
            .and(|status, _, _: &HeaderMap, _: &axum::http::Extensions| {
                status != StatusCode::NOT_MODIFIED
            });
        router.layer(
            CompressionLayer::new()
                .br(true)
                .zstd(true)
                .gzip(true)
                .compress_when(predicate),
        )
    } else {
        router
    };
    router.layer(
        TraceLayer::new_for_http()
            .make_span_with(|request: &Request| {
                // The path only: search terms in query strings are not logged.
                tracing::info_span!("request", method = %request.method(), path = %request.uri().path())
            })
            .on_response(DefaultOnResponse::new().level(Level::INFO).latency_unit(tower_http::LatencyUnit::Millis)),
    )
}

/// A panic in a handler answers 500 with a JSON error instead of dropping the connection; the
/// server keeps running and the panic is logged.
pub fn catch_panics() -> CatchPanicLayer<fn(Box<dyn std::any::Any + Send + 'static>) -> Response> {
    fn on_panic(panic: Box<dyn std::any::Any + Send + 'static>) -> Response {
        let detail = panic
            .downcast_ref::<String>()
            .map(String::as_str)
            .or_else(|| panic.downcast_ref::<&str>().copied())
            .unwrap_or("unknown panic");
        tracing::error!(panic = detail, "request handler panicked");
        error_body(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal_error",
            "The request failed unexpectedly.",
        )
    }
    CatchPanicLayer::custom(on_panic as fn(Box<dyn std::any::Any + Send + 'static>) -> Response)
}

/// Answers 504 when a request runs longer than `limit`. Dropping the handler future cancels its
/// running statement (see `CancelOnDrop`), so no work outlives the response.
async fn request_timeout(State(limit): State<Duration>, request: Request, next: Next) -> Response {
    match tokio::time::timeout(limit, next.run(request)).await {
        Ok(response) => response,
        Err(_) => {
            tracing::warn!("request timed out");
            error_body(
                StatusCode::GATEWAY_TIMEOUT,
                "request_timeout",
                "The request took too long.",
            )
        }
    }
}

async fn static_cache_headers(request: Request, next: Next) -> Response {
    let path = request.uri().path().to_owned();
    let mut response = next.run(request).await;
    if path.starts_with("/api") || response.headers().contains_key(CACHE_CONTROL) {
        return response;
    }
    // CompressionLayer skips pre-encoded bodies, including its automatic Vary.
    if path.starts_with("/assets/") {
        response.headers_mut().append(VARY, ACCEPT_ENCODING.into());
    }
    let value = if !response.status().is_success() {
        NO_STORE
    } else if path.starts_with("/assets/")
        || path.starts_with("/data/releases/")
        || path.starts_with("/data/accelerators/")
    {
        IMMUTABLE
    } else if path.starts_with("/data/") {
        MANIFEST
    } else {
        "no-cache"
    };
    response
        .headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static(value));
    response
}

async fn api_not_found() -> Response {
    error_body(StatusCode::NOT_FOUND, "not_found", "No such API endpoint.")
}

async fn data_not_found() -> Response {
    error_body(StatusCode::NOT_FOUND, "not_found", "No such data file.")
}

async fn method_not_allowed() -> Response {
    error_body(
        StatusCode::METHOD_NOT_ALLOWED,
        "method_not_allowed",
        "Method not allowed for this endpoint.",
    )
}

async fn live() -> Response {
    cached(&json!({ "status": "up" }), NO_STORE)
}

/// Readiness: 200 only when PostgreSQL answers within the pool and statement timeouts.
/// Data endpoints answer 503 until the schema has been verified, and never from a database with
/// another schema or normalisation version. Health checks stay available.
async fn require_verified_schema(
    State(readiness): State<Arc<ReadinessFlag>>,
    request: Request,
    next: Next,
) -> Response {
    if !request.uri().path().starts_with("/api/v1/") {
        return next.run(request).await;
    }
    match readiness.get() {
        Readiness::Ready => next.run(request).await,
        Readiness::Starting => error_body(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_ready",
            "The service is starting; the database has not been verified yet.",
        ),
        Readiness::SchemaMismatch => error_body(
            StatusCode::SERVICE_UNAVAILABLE,
            "schema_mismatch",
            "The database has another schema or normalisation version than this server.",
        ),
    }
}

async fn health(State(state): State<AppState>) -> Response {
    let not_ready = match state.readiness.get() {
        Readiness::Ready => None,
        Readiness::Starting => Some("starting"),
        Readiness::SchemaMismatch => Some("schema_mismatch"),
    };
    if let Some(status) = not_ready {
        let mut response = cached(&json!({ "status": status }), NO_STORE);
        *response.status_mut() = StatusCode::SERVICE_UNAVAILABLE;
        response
            .headers_mut()
            .insert(RETRY_AFTER, HeaderValue::from_static("5"));
        return response;
    }
    match state.db.health().await {
        Ok((version, active)) => cached(
            &json!({
                "status": "ready",
                "database": { "reachable": true, "postgres": version, "activeReleases": active },
            }),
            NO_STORE,
        ),
        Err(error) => {
            tracing::warn!(?error, "readiness check failed");
            let mut response = cached(
                &json!({ "status": "degraded", "database": { "reachable": false } }),
                NO_STORE,
            );
            *response.status_mut() = StatusCode::SERVICE_UNAVAILABLE;
            response
                .headers_mut()
                .insert(RETRY_AFTER, HeaderValue::from_static("5"));
            response
        }
    }
}

async fn stats(State(state): State<AppState>) -> Result<Response, ApiError> {
    if !state.enable_stats {
        return Err(ApiError::NotFound(
            "not_found",
            "No such API endpoint.".into(),
        ));
    }
    Ok(cached(&state.db.stats_snapshot(), NO_STORE))
}

async fn manifest(State(state): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    Ok(cached_with_etag(
        &headers,
        &state.db.manifest().await?,
        MANIFEST,
    ))
}

async fn dataset_release(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((dataset, release)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    check_release(&dataset, &release)?;
    let rel = state.db.release(&dataset, &release).await?;
    Ok(cached_with_etag(&headers, &rel.dataset_meta, RELEASE))
}

async fn query_post(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<QueryRequest>,
) -> Result<Response, ApiError> {
    run_query(&state, req, NO_STORE).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct QueryParams {
    dataset: String,
    release: String,
    #[serde(default)]
    q: String,
    area: Option<String>,
    viewport: Option<String>,
    zoom: f64,
    #[serde(default)]
    offset: i64,
    #[serde(default = "default_limit")]
    limit: i64,
    #[serde(default = "default_include_markers", rename = "includeMarkers")]
    include_markers: bool,
}

fn parse_bounds(text: &str) -> Result<Bounds, ApiError> {
    let parts: Vec<f64> = text
        .split(',')
        .map(|p| p.trim().parse::<f64>())
        .collect::<Result<_, _>>()
        .map_err(|_| {
            bad(
                "invalid_bounds",
                "Bounds must be four comma-separated numbers.",
            )
        })?;
    <[f64; 4]>::try_from(parts).map_err(|_| {
        bad(
            "invalid_bounds",
            "Bounds must be four comma-separated numbers.",
        )
    })
}

fn query_error(error: axum::extract::rejection::QueryRejection) -> ApiError {
    bad("invalid_query", &error.body_text())
}

async fn query_get(
    State(state): State<AppState>,
    params: Result<Query<QueryParams>, axum::extract::rejection::QueryRejection>,
) -> Result<Response, ApiError> {
    let Query(p) = params.map_err(query_error)?;
    let req = QueryRequest {
        dataset: p.dataset,
        release: p.release,
        q: p.q,
        area: p.area.as_deref().map(parse_bounds).transpose()?,
        viewport: p.viewport.as_deref().map(parse_bounds).transpose()?,
        zoom: p.zoom,
        offset: p.offset,
        limit: p.limit,
        include_markers: p.include_markers,
    };
    run_query(&state, req, RELEASE).await
}

async fn run_query(
    state: &AppState,
    req: QueryRequest,
    cache_control: &'static str,
) -> Result<Response, ApiError> {
    check_release(&req.dataset, &req.release)?;
    check_term(&req.q)?;
    check_map(req.viewport, req.area, req.zoom, req.offset, req.limit)?;
    Ok(cached(&state.db.query(&req).await?, cache_control))
}

async fn cluster_members(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<ClusterMembersRequest>,
) -> Result<Response, ApiError> {
    check_release(&req.dataset, &req.release)?;
    check_term(&req.q)?;
    check_map(
        Some(req.viewport),
        req.area,
        req.zoom,
        req.offset,
        req.limit,
    )?;
    Ok(cached(&state.db.cluster_members(&req).await?, NO_STORE))
}

async fn suggest_post(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<SuggestRequest>,
) -> Result<Response, ApiError> {
    check_release(&req.dataset, &req.release)?;
    check_term(&req.q)?;
    Ok(cached(
        &state.db.suggest(&req.dataset, &req.release, &req.q).await?,
        NO_STORE,
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SuggestParams {
    dataset: String,
    release: String,
    q: String,
}

async fn suggest_get(
    State(state): State<AppState>,
    params: Result<Query<SuggestParams>, axum::extract::rejection::QueryRejection>,
) -> Result<Response, ApiError> {
    let Query(p) = params.map_err(query_error)?;
    check_release(&p.dataset, &p.release)?;
    check_term(&p.q)?;
    Ok(cached(
        &state.db.suggest(&p.dataset, &p.release, &p.q).await?,
        RELEASE,
    ))
}

fn check_source_id(source_id: &str) -> Result<(), ApiError> {
    if source_id.is_empty() || source_id.len() > 512 {
        return Err(bad(
            "invalid_source_id",
            "The record ID must be 1 to 512 bytes.",
        ));
    }
    Ok(())
}

async fn detail_post(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<DetailRequest>,
) -> Result<Response, ApiError> {
    check_release(&req.dataset, &req.release)?;
    check_source_id(&req.source_id)?;
    Ok(cached(
        &state
            .db
            .detail(&req.dataset, &req.release, &req.source_id)
            .await?,
        NO_STORE,
    ))
}

async fn detail_get(
    State(state): State<AppState>,
    Path((dataset, release, source_id)): Path<(String, String, String)>,
) -> Result<Response, ApiError> {
    check_release(&dataset, &release)?;
    check_source_id(&source_id)?;
    Ok(cached(
        &state.db.detail(&dataset, &release, &source_id).await?,
        RELEASE,
    ))
}

/// Used by `tree-atlas-server --healthcheck` (container images have no curl).
pub async fn probe(address: std::net::SocketAddr) -> bool {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let attempt = async {
        let mut stream = tokio::net::TcpStream::connect(address).await.ok()?;
        stream
            .write_all(
                b"GET /api/health/live HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
            )
            .await
            .ok()?;
        let mut head = [0u8; 12];
        stream.read_exact(&mut head).await.ok()?;
        Some(head.starts_with(b"HTTP/1.1 200"))
    };
    tokio::time::timeout(Duration::from_secs(3), attempt)
        .await
        .ok()
        .flatten()
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;

    #[tokio::test]
    async fn a_panicking_handler_answers_500_json() {
        let router: Router = Router::new()
            .route("/boom", get(|| async { panic!("boom") }))
            .layer(catch_panics());
        let response = router
            .oneshot(
                Request::get("/boom")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(response.headers()[CACHE_CONTROL], NO_STORE);
    }

    #[test]
    fn etag_matching_follows_rfc9110_weak_comparison() {
        assert!(etag_matches("W/\"abc\"", "W/\"abc\""));
        assert!(etag_matches("\"abc\"", "W/\"abc\""));
        assert!(etag_matches("W/\"abc\"", "\"abc\""));
        assert!(etag_matches("\"other\", W/\"abc\"", "W/\"abc\""));
        assert!(etag_matches("*", "W/\"abc\""));
        assert!(!etag_matches("\"def\"", "W/\"abc\""));
    }
}
