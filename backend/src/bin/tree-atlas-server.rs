use anyhow::{Context, Result};
use clap::Parser;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;
use tree_atlas_backend::api::{self, AppState, HttpSettings};
use tree_atlas_backend::db::{AtlasDb, Settings};
use tree_atlas_backend::startup::{self, Readiness, ReadinessFlag};

/// Tree Atlas inventory API. Every option can also be set through its environment variable.
#[derive(Parser, Debug)]
#[command(name = "tree-atlas-server", version)]
struct Args {
    /// PostgreSQL connection URL. Alternatively set PGHOST, PGPORT, PGUSER, PGPASSWORD (or
    /// PGPASSWORD_FILE) and PGDATABASE. Use a role that can only read the atlas schema.
    #[arg(long, env = "DATABASE_URL", hide_env_values = true)]
    database_url: Option<String>,

    #[arg(long, env = "BIND_ADDR", default_value = "127.0.0.1:8080")]
    bind_addr: SocketAddr,

    /// Maximum PostgreSQL connections.
    #[arg(long, env = "DB_POOL_MAX", default_value_t = 16)]
    pool_max: usize,

    /// How long a request waits for a free connection before it gets 503.
    #[arg(long, env = "POOL_WAIT_TIMEOUT_MS", default_value_t = 1000)]
    pool_wait_timeout_ms: u64,

    /// Server-side limit for every SQL statement (PostgreSQL statement_timeout).
    #[arg(long, env = "STATEMENT_TIMEOUT_MS", default_value_t = 5000)]
    statement_timeout_ms: u64,

    /// Searches and geometry loads allowed to run at once; the rest queue.
    #[arg(long, env = "SEARCH_CONCURRENCY", default_value_t = 4)]
    search_concurrency: usize,

    /// How long a search may queue for a slot before it gets 503.
    #[arg(long, env = "SEARCH_QUEUE_TIMEOUT_MS", default_value_t = 2000)]
    search_queue_timeout_ms: u64,

    /// Weighted cache budget for immutable pages, geometry, dictionaries and search selections.
    #[arg(long, env = "CACHE_MAX_BYTES", default_value_t = 512 * 1024 * 1024)]
    cache_max_bytes: u64,

    /// Whole-request limit; the request's statements are cancelled when it is reached.
    #[arg(long, env = "REQUEST_TIMEOUT_MS", default_value_t = 10_000)]
    request_timeout_ms: u64,

    /// Compress responses (turn off behind a proxy that compresses).
    #[arg(long, env = "COMPRESSION", default_value_t = true, action = clap::ArgAction::Set,
          value_parser = clap::builder::BoolishValueParser::new())]
    compression: bool,

    /// Optional directory to serve as the static site (a `pnpm build` output).
    #[arg(long, env = "STATIC_DIR")]
    static_dir: Option<PathBuf>,

    /// Immutable data root containing releases/ and provenance/ (e.g. public/data).
    #[arg(long, env = "ARCHIVE_DIR", requires = "static_dir")]
    archive_dir: Option<PathBuf>,

    /// Expose /api/stats (pool, cache and limiter counters).
    #[arg(long, env = "ENABLE_STATS", default_value_t = false, action = clap::ArgAction::Set,
          value_parser = clap::builder::BoolishValueParser::new())]
    enable_stats: bool,

    /// Log format: text or json.
    #[arg(long, env = "LOG_FORMAT", default_value = "text")]
    log_format: String,

    /// Check that a server on --bind-addr is up, then exit 0 or 1 (for container healthchecks).
    #[arg(long)]
    healthcheck: bool,
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    if args.healthcheck {
        std::process::exit(if api::probe(args.bind_addr).await {
            0
        } else {
            1
        });
    }
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,tokio_postgres=warn"));
    if args.log_format == "json" {
        tracing_subscriber::fmt()
            .json()
            .with_env_filter(filter)
            .init();
    } else {
        tracing_subscriber::fmt().with_env_filter(filter).init();
    }

    let pg_config = tree_atlas_backend::pgconfig::from_process(args.database_url.clone())?;
    let settings = Settings {
        pool_max: args.pool_max,
        pool_wait: Duration::from_millis(args.pool_wait_timeout_ms),
        statement_timeout: Duration::from_millis(args.statement_timeout_ms),
        search_concurrency: args.search_concurrency,
        search_queue_wait: Duration::from_millis(args.search_queue_timeout_ms),
        cache_bytes: args.cache_max_bytes,
    };
    tracing::info!(?settings, "starting");
    // Bind first: liveness answers even while the database is unreachable or unresponsive.
    let listener = TcpListener::bind(args.bind_addr)
        .await
        .with_context(|| format!("binding {}", args.bind_addr))?;
    // Schema and normalisation versions are verified in the background, each attempt bounded by
    // the statement timeout; until they match, readiness and data endpoints answer 503.
    let readiness = ReadinessFlag::new(Readiness::Starting);
    startup::watch_schema(
        pg_config.clone(),
        readiness.clone(),
        Duration::from_millis(args.statement_timeout_ms),
        Duration::from_secs(2),
    );
    let db = AtlasDb::new(pg_config, settings)?;
    let http = HttpSettings {
        request_timeout: Duration::from_millis(args.request_timeout_ms),
        compression: args.compression,
        static_dir: args.static_dir,
        archive_dir: args.archive_dir,
    };
    let router = api::build_router(
        AppState {
            db,
            enable_stats: args.enable_stats,
            readiness,
        },
        &http,
    );
    tracing::info!(address = %listener.local_addr()?, "listening");
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("server error")
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            signal.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("shutting down");
}
