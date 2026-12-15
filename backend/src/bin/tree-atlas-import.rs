use anyhow::{Context, Result, bail};
use clap::Parser;
use std::path::PathBuf;
use std::time::Instant;
use tokio_postgres::NoTls;
use tree_atlas_backend::import::{self, ImportOptions};

/// Import published Tree Atlas releases from `public/data` into PostgreSQL, or retire one.
#[derive(Parser, Debug)]
#[command(name = "tree-atlas-import", version)]
struct Args {
    /// PostgreSQL connection URL, e.g. postgres://tree_atlas@127.0.0.1:5432/tree_atlas.
    /// Alternatively set PGHOST, PGPORT, PGUSER, PGPASSWORD (or
    /// PGPASSWORD_FILE) and PGDATABASE, which take any password without URL encoding.
    #[arg(long, env = "DATABASE_URL", hide_env_values = true)]
    database_url: Option<String>,

    /// Directory with manifest.json and releases/, normally the repository's public/data.
    #[arg(long, default_value = "public/data")]
    data_dir: PathBuf,

    /// Dataset ID to import (repeatable).
    #[arg(long = "dataset")]
    datasets: Vec<String>,

    /// Import every dataset in manifest.json.
    #[arg(long)]
    all: bool,

    /// Also import the archived releases of the selected datasets, for saved links. Roughly
    /// doubles the database for cities with several retained releases.
    #[arg(long)]
    include_archived: bool,

    /// Accept a release whose ID cannot be reproduced from its provenance and records.
    #[arg(long)]
    allow_unverified_identity: bool,

    /// Apply the bundled schema (sql/schema.sql) before importing. Safe to repeat.
    #[arg(long)]
    init_schema: bool,

    /// Retire this release instead of importing: drop its rows and keep an audited tombstone.
    #[arg(long, value_name = "RELEASE", conflicts_with_all = ["datasets", "all", "include_archived"])]
    retire: Option<String>,

    /// Why the release is retired (required with --retire; stored in atlas.release_events).
    #[arg(long, requires = "retire")]
    reason: Option<String>,
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    let config = tree_atlas_backend::pgconfig::from_process(args.database_url.clone())?;
    let (mut client, connection) = config
        .connect(NoTls)
        .await
        .context("connecting to PostgreSQL")?;
    tokio::spawn(async move {
        if let Err(error) = connection.await {
            eprintln!("postgres connection error: {error}");
        }
    });
    if args.init_schema {
        import::apply_schema(&client).await?;
        println!("Schema applied");
    }
    let started = Instant::now();
    if let Some(release) = &args.retire {
        let Some(reason) = &args.reason else {
            bail!("--retire needs --reason");
        };
        import::retire(&client, release, reason).await?;
        println!("RETIRED {release}");
        return Ok(());
    }
    if !args.all && args.datasets.is_empty() {
        if args.init_schema {
            return Ok(());
        }
        bail!("choose --all, at least one --dataset, or --retire");
    }
    let options = ImportOptions {
        data_dir: args.data_dir,
        datasets: args.datasets,
        all: args.all,
        include_archived: args.include_archived,
        allow_unverified_identity: args.allow_unverified_identity,
    };
    let report = import::run(&mut client, &options, &|line| println!("{line}")).await?;
    println!(
        "Done in {:.1} s: {} imported, {} activated, {} skipped",
        started.elapsed().as_secs_f64(),
        report.imported.len(),
        report.activated.len(),
        report.skipped.len()
    );
    Ok(())
}
