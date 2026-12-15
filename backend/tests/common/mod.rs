//! Shared setup for the integration tests: a throwaway PostgreSQL database per test, the fixture
//! catalogue imported into it, and an in-process router.
//!
//! Set `TEST_DATABASE_URL` to a server where the user may create databases, for example
//! `postgres://tree_atlas@127.0.0.1:55432/postgres`. Without it the tests are skipped, unless
//! `REQUIRE_TEST_DATABASE=1` (as in CI), which makes a missing database a failure.
#![allow(dead_code)]

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
use tokio_postgres::{Client, Config, NoTls};
use tower::ServiceExt;
use tree_atlas_backend::api::{AppState, HttpSettings, build_router};
use tree_atlas_backend::db::{AtlasDb, Settings};
use tree_atlas_backend::import::{self, ImportOptions};

pub fn fixture_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/data")
}

pub fn expected() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/expected.json");
    serde_json::from_slice(&std::fs::read(path).expect("expected.json")).expect("JSON")
}

pub struct TestDb {
    pub name: String,
    pub config: Config,
    admin: Config,
}

static COUNTER: AtomicU32 = AtomicU32::new(0);

pub async fn connect(config: &Config) -> Client {
    let (client, connection) = config.connect(NoTls).await.expect("connect");
    tokio::spawn(async move {
        let _ = connection.await;
    });
    client
}

impl TestDb {
    /// A fresh database with the schema applied, or `None` when no test server is configured.
    pub async fn create() -> Option<Self> {
        let Ok(url) = std::env::var("TEST_DATABASE_URL") else {
            if std::env::var("REQUIRE_TEST_DATABASE").is_ok() {
                panic!("REQUIRE_TEST_DATABASE is set but TEST_DATABASE_URL is not");
            }
            eprintln!("TEST_DATABASE_URL is not set; skipping a PostgreSQL integration test");
            return None;
        };
        let admin: Config = url.parse().expect("TEST_DATABASE_URL");
        let name = format!(
            "tree_atlas_test_{}_{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::SeqCst)
        );
        let client = connect(&admin).await;
        client
            .batch_execute(&format!("DROP DATABASE IF EXISTS {name}; "))
            .await
            .expect("drop");
        client
            .batch_execute(&format!("CREATE DATABASE {name}"))
            .await
            .expect("create database");
        let mut config = admin.clone();
        config.dbname(&name);
        let db = connect(&config).await;
        import::apply_schema(&db).await.expect("schema");
        // Applying the schema twice must be harmless.
        import::apply_schema(&db).await.expect("schema again");
        Some(Self {
            name,
            config,
            admin,
        })
    }

    pub async fn client(&self) -> Client {
        connect(&self.config).await
    }

    pub async fn import(
        &self,
        data_dir: PathBuf,
        include_archived: bool,
    ) -> anyhow::Result<import::ImportReport> {
        let mut client = self.client().await;
        import::run(
            &mut client,
            &ImportOptions {
                data_dir,
                all: true,
                include_archived,
                ..Default::default()
            },
            &|_| {},
        )
        .await
    }

    pub fn service(&self, settings: Settings, http: HttpSettings) -> (AtlasDb, Router) {
        let db = AtlasDb::new(self.config.clone(), settings).expect("pool");
        let router = build_router(
            AppState {
                db: db.clone(),
                enable_stats: true,
                readiness: tree_atlas_backend::startup::ReadinessFlag::new(
                    tree_atlas_backend::startup::Readiness::Ready,
                ),
            },
            &http,
        );
        (db, router)
    }

    pub fn router(&self) -> Router {
        self.service(Settings::default(), HttpSettings::default()).1
    }

    pub async fn drop_database(self) {
        let client = connect(&self.admin).await;
        let _ = client
            .batch_execute(&format!(
                "DROP DATABASE IF EXISTS {} WITH (FORCE)",
                self.name
            ))
            .await;
    }
}

pub struct Reply {
    pub status: StatusCode,
    pub headers: axum::http::HeaderMap,
    pub json: Value,
}

pub async fn send(router: &Router, request: Request<Body>) -> Reply {
    let response = router.clone().oneshot(request).await.expect("infallible");
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    let json = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes)
            .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into()))
    };
    Reply {
        status,
        headers,
        json,
    }
}

pub async fn get(router: &Router, uri: &str) -> Reply {
    send(router, Request::get(uri).body(Body::empty()).unwrap()).await
}

pub async fn post_raw(router: &Router, uri: &str, body: impl Into<Body>) -> Reply {
    send(
        router,
        Request::post(uri)
            .header("content-type", "application/json")
            .body(body.into())
            .unwrap(),
    )
    .await
}

pub async fn post(router: &Router, uri: &str, body: &Value) -> Reply {
    post_raw(router, uri, body.to_string()).await
}

pub fn fast_settings() -> Settings {
    Settings {
        pool_wait: Duration::from_millis(500),
        ..Settings::default()
    }
}
