//! Startup verification that never blocks the HTTP listener.
//!
//! The server binds and answers liveness at once. A background task checks the schema and
//! normalisation versions with a deadline and retries until they match; until then readiness
//! reports "starting" (or "schema_mismatch") and data endpoints answer 503, so a database that
//! accepts connections but never replies cannot keep the process from starting, and a mismatched
//! database is never served.

use crate::import::check_schema;
use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::Duration;
use tokio_postgres::{Config, NoTls};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Readiness {
    /// The schema has not been verified yet (database unreachable or still being checked).
    Starting,
    /// Schema and normalisation versions match this build.
    Ready,
    /// The database answered with another schema or normalisation version.
    SchemaMismatch,
}

/// Shared readiness flag.
#[derive(Debug)]
pub struct ReadinessFlag(AtomicU8);

impl ReadinessFlag {
    pub fn new(state: Readiness) -> Arc<Self> {
        let flag = Arc::new(Self(AtomicU8::new(0)));
        flag.set(state);
        flag
    }
    pub fn get(&self) -> Readiness {
        match self.0.load(Ordering::Acquire) {
            1 => Readiness::Ready,
            2 => Readiness::SchemaMismatch,
            _ => Readiness::Starting,
        }
    }
    pub fn set(&self, state: Readiness) {
        let value = match state {
            Readiness::Starting => 0,
            Readiness::Ready => 1,
            Readiness::SchemaMismatch => 2,
        };
        self.0.store(value, Ordering::Release);
    }
}

#[derive(Debug)]
pub enum CheckError {
    /// No answer within the deadline, or the connection failed.
    Unreachable(String),
    /// The database answered, but its schema or normalisation version is not this build's.
    Mismatch(String),
}

/// Connects and verifies the schema, all within `deadline`.
pub async fn check_once(config: &Config, deadline: Duration) -> Result<(), CheckError> {
    let mut config = config.clone();
    config.connect_timeout(deadline);
    let attempt = async {
        let (client, connection) = config
            .connect(NoTls)
            .await
            .map_err(|e| CheckError::Unreachable(e.to_string()))?;
        tokio::spawn(connection);
        check_schema(&client).await.map_err(|error| {
            // A database error (a missing table, a wrong version) is a mismatch; a broken
            // connection is not.
            let lost = error
                .chain()
                .filter_map(|cause| cause.downcast_ref::<tokio_postgres::Error>())
                .any(|e| e.code().is_none());
            if lost {
                CheckError::Unreachable(format!("{error:#}"))
            } else {
                CheckError::Mismatch(format!("{error:#}"))
            }
        })
    };
    match tokio::time::timeout(deadline, attempt).await {
        Ok(result) => result,
        Err(_) => Err(CheckError::Unreachable(format!(
            "no answer within {} ms",
            deadline.as_millis()
        ))),
    }
}

/// Retries [`check_once`] until the schema matches, updating `flag` as it goes.
pub fn watch_schema(
    config: Config,
    flag: Arc<ReadinessFlag>,
    deadline: Duration,
    retry: Duration,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        loop {
            match check_once(&config, deadline).await {
                Ok(()) => {
                    flag.set(Readiness::Ready);
                    tracing::info!("database schema verified; ready");
                    return;
                }
                Err(CheckError::Mismatch(reason)) => {
                    flag.set(Readiness::SchemaMismatch);
                    tracing::error!(%reason, "refusing to serve data from this database");
                }
                Err(CheckError::Unreachable(reason)) => {
                    tracing::warn!(%reason, "database not verified yet");
                }
            }
            tokio::time::sleep(retry).await;
        }
    })
}
