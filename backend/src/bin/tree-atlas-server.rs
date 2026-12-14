use anyhow::{Context, Result};
use std::net::SocketAddr;
use std::path::PathBuf;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;
use tree_atlas_backend::api::{AppState, build_router};
use tree_atlas_backend::db::AtlasDb;

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("tree_atlas_server=info,tower_http=warn")),
        )
        .init();

    let database_url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://tree_atlas:tree_atlas_dev@127.0.0.1:5432/tree_atlas".into()
    });
    let bind_addr: SocketAddr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8080".into())
        .parse()
        .context("invalid BIND_ADDR")?;
    let pool_max: usize = std::env::var("DB_POOL_MAX")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(32);
    let cache_cap: u64 = std::env::var("SUMMARY_CACHE_CAPACITY")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2048);
    let enable_stats = std::env::var("ENABLE_STATS")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let static_dir = std::env::var("STATIC_DIR")
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);

    let db = AtlasDb::connect(&database_url, pool_max, cache_cap)?;
    let (pg_version, active_count) = db.health().await.context("initial postgres health check")?;
    tracing::info!(
        postgres = %pg_version,
        active_datasets = active_count,
        pool_max,
        cache_cap,
        "connected to PostgreSQL"
    );

    let router = build_router(AppState { db, enable_stats }, static_dir);
    let listener = TcpListener::bind(bind_addr)
        .await
        .with_context(|| format!("failed to bind {bind_addr}"))?;
    let local_addr = listener.local_addr()?;
    tracing::info!(%local_addr, "tree-atlas-server listening");

    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("server error")?;
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("shutdown signal received");
}
