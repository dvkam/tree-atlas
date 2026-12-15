//! Importer and schema tests against a real PostgreSQL.

mod common;

use axum::http::StatusCode;
use common::{TestDb, fixture_dir, get};
use std::path::{Path, PathBuf};
use tree_atlas_backend::import::{self, ImportOptions};
use tree_atlas_backend::release;

fn copy_dir(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            std::fs::copy(entry.path(), target).unwrap();
        }
    }
}

fn scratch_copy(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("tree-atlas-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    copy_dir(&fixture_dir(), &dir);
    dir
}

async fn count(db: &TestDb, sql: &str) -> i64 {
    db.client().await.query_one(sql, &[]).await.unwrap().get(0)
}

#[tokio::test(flavor = "multi_thread")]
async fn imports_every_format_once_and_archives_only_on_request() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let report = db.import(fixture_dir(), false).await.unwrap();
    assert_eq!(report.imported.len(), 4);
    let formats: Vec<u8> = report.imported.iter().map(|r| r.format_version).collect();
    assert!(formats.contains(&2) && formats.contains(&3));
    for imported in &report.imported {
        assert!(
            imported.identity_scheme.is_some(),
            "{} identity",
            imported.release
        );
        assert!(imported.detail_order_matches_index);
    }
    assert_eq!(count(&db, "SELECT count(*) FROM atlas.releases").await, 4);
    assert_eq!(
        count(&db, "SELECT count(*) FROM atlas.active_releases").await,
        4
    );

    // Re-running changes nothing.
    let again = db.import(fixture_dir(), false).await.unwrap();
    assert!(again.imported.is_empty());
    assert_eq!(again.skipped.len(), 4);

    // Archived releases (here the version-one Geneva release) only with --include-archived.
    let archived = db.import(fixture_dir(), true).await.unwrap();
    assert_eq!(archived.imported.len(), 1);
    assert_eq!(archived.imported[0].format_version, 1);
    assert!(archived.imported[0].identity_scheme.is_none());
    assert_eq!(
        count(
            &db,
            "SELECT count(*) FROM atlas.releases WHERE NOT is_active"
        )
        .await,
        1
    );
    assert_eq!(
        count(&db, "SELECT count(*) FROM atlas.active_releases").await,
        4
    );
    let total: i64 = release::read_manifest(&fixture_dir())
        .unwrap()
        .datasets
        .iter()
        .map(|d| i64::from(d.count))
        .sum::<i64>()
        + 60;
    assert_eq!(
        count(&db, "SELECT count(*) FROM atlas.records").await,
        total
    );
    assert_eq!(
        count(&db, "SELECT count(*) FROM atlas.details").await,
        total
    );
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn rejects_corrupted_releases_without_committing_anything() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let manifest = release::read_manifest(&fixture_dir()).unwrap();
    let brussels = manifest
        .datasets
        .iter()
        .find(|d| d.id == "brussels")
        .unwrap()
        .clone();

    // One flipped byte in a detail shard.
    let dir = scratch_copy("flipped");
    let shard = dir
        .join("releases")
        .join(&brussels.release)
        .join("detail-1.bin");
    let mut bytes = std::fs::read(&shard).unwrap();
    bytes[100] ^= 1;
    std::fs::write(&shard, bytes).unwrap();
    let error = db.import(dir.clone(), false).await.unwrap_err();
    assert!(
        format!("{error:#}").contains("SHA-256 mismatch"),
        "{error:#}"
    );
    // Releases before Brussels committed; Brussels and the catalogue pointer did not.
    assert_eq!(
        count(
            &db,
            "SELECT count(*) FROM atlas.releases WHERE dataset = 'brussels'"
        )
        .await,
        0
    );
    assert_eq!(count(&db, "SELECT count(*) FROM atlas.catalogue").await, 0);
    assert_eq!(
        count(&db, "SELECT count(*) FROM pg_tables WHERE schemaname = 'atlas' AND tablename LIKE 'records\\_%'").await,
        3
    );
    let _ = std::fs::remove_dir_all(&dir);

    // Provenance that differs from what the release ID was derived from.
    let dir = scratch_copy("provenance");
    let provenance = dir
        .join("releases")
        .join(&brussels.release)
        .join("provenance.json");
    let text = std::fs::read_to_string(&provenance).unwrap();
    std::fs::write(
        &provenance,
        text.replace("Synthetic brussels fixture", "Someone else"),
    )
    .unwrap();
    let mut client = db.client().await;
    let options = ImportOptions {
        data_dir: dir.clone(),
        datasets: vec!["brussels".into()],
        ..Default::default()
    };
    let error = import::run(&mut client, &options, &|_| {})
        .await
        .unwrap_err();
    assert!(
        format!("{error:#}").contains("does not match a SHA-256"),
        "{error:#}"
    );
    assert_eq!(
        count(
            &db,
            "SELECT count(*) FROM atlas.releases WHERE dataset = 'brussels'"
        )
        .await,
        0
    );
    let allowed = ImportOptions {
        allow_unverified_identity: true,
        ..options
    };
    let report = import::run(&mut client, &allowed, &|_| {}).await.unwrap();
    assert_eq!(report.imported.len(), 1);
    assert!(report.imported[0].identity_scheme.is_none());
    let _ = std::fs::remove_dir_all(&dir);
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn releases_are_immutable_and_retired_through_one_audited_function() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    db.import(fixture_dir(), true).await.unwrap();
    let client = db.client().await;
    let refused = [
        "UPDATE atlas.releases SET dataset_meta = '{}'::jsonb",
        "UPDATE atlas.releases SET expected_count = expected_count + 1",
        "UPDATE atlas.releases SET status = 'loading'",
        "DELETE FROM atlas.releases",
        "TRUNCATE atlas.releases CASCADE",
        "UPDATE atlas.records SET lat = 0",
        "DELETE FROM atlas.records",
        "DELETE FROM atlas.details",
        "UPDATE atlas.dictionary SET value = 'x'",
        "DELETE FROM atlas.release_geometry",
        "TRUNCATE atlas.records_1",
        "TRUNCATE atlas.details_1",
        "INSERT INTO atlas.dictionary SELECT release_key, 100000, 'x', 'x' FROM atlas.dictionary LIMIT 1",
    ];
    for sql in refused {
        assert!(client.batch_execute(sql).await.is_err(), "{sql} must fail");
    }

    let manifest = release::read_manifest(&fixture_dir()).unwrap();
    let active = &manifest
        .datasets
        .iter()
        .find(|d| d.id == "geneva")
        .unwrap()
        .release;
    let archived = release::read_release_entries(&fixture_dir())
        .unwrap()
        .into_iter()
        .find(|e| e.id == "geneva" && &e.release != active)
        .unwrap()
        .release;
    let error = import::retire(&client, active, "test").await.unwrap_err();
    assert!(format!("{error:#}").contains("is active"), "{error:#}");
    assert!(
        import::retire(&client, &archived, " ").await.is_err(),
        "a reason is required"
    );

    let router = db.router();
    let before = get(&router, &format!("/api/v1/datasets/geneva/{archived}")).await;
    assert_eq!(before.status, StatusCode::OK);
    let key: i32 = client
        .query_one(
            "SELECT key FROM atlas.releases WHERE release = $1",
            &[&archived],
        )
        .await
        .unwrap()
        .get(0);
    import::retire(&client, &archived, "superseded; links expired")
        .await
        .unwrap();
    let row = client
        .query_one(
            "SELECT status, retired_at IS NOT NULL,
                    (SELECT count(*) FROM atlas.records WHERE release_key = $2),
                    (SELECT count(*) FROM atlas.dictionary WHERE release_key = $2),
                    to_regclass(format('atlas.records_%s', $2::int)) IS NULL,
                    to_regclass(format('atlas.details_%s', $2::int)) IS NULL,
                    (SELECT detail->>'reason' FROM atlas.release_events
                      WHERE release = $1 AND event = 'retired')
             FROM atlas.releases WHERE release = $1",
            &[&archived, &key],
        )
        .await
        .unwrap();
    assert_eq!(row.get::<_, String>(0), "retired");
    assert!(row.get::<_, bool>(1));
    assert_eq!(row.get::<_, i64>(2), 0);
    assert_eq!(row.get::<_, i64>(3), 0);
    assert!(row.get::<_, bool>(4) && row.get::<_, bool>(5));
    assert_eq!(row.get::<_, String>(6), "superseded; links expired");
    // A fresh server no longer serves it, and the importer refuses to bring it back silently.
    let after = get(&db.router(), &format!("/api/v1/datasets/geneva/{archived}")).await;
    assert_eq!(after.status, StatusCode::NOT_FOUND);
    // Not cached: caches holding the release's answers drop them when they revalidate.
    assert_eq!(after.headers[axum::http::header::CACHE_CONTROL], "no-store");
    let report = db.import(fixture_dir(), true).await.unwrap();
    assert!(report.skipped.contains(&archived));
    assert!(import::retire(&client, &archived, "again").await.is_err());
    // A database normalised under another contract version is refused.
    client
        .batch_execute("UPDATE atlas.normalization SET version = version + 1")
        .await
        .unwrap();
    let error = import::check_schema(&client).await.unwrap_err();
    assert!(
        format!("{error:#}").contains("normalised with version"),
        "{error:#}"
    );
    // So is one with an older schema, whose suggestion statistics differ.
    client
        .batch_execute(
            "UPDATE atlas.normalization SET version = version - 1;
             UPDATE atlas.schema_version SET version = 4",
        )
        .await
        .unwrap();
    let error = import::check_schema(&client).await.unwrap_err();
    assert!(format!("{error:#}").contains("schema version"), "{error:#}");
    // Other releases are untouched.
    assert_eq!(
        count(&db, "SELECT count(*) FROM atlas.active_releases").await,
        4
    );
    db.drop_database().await;
}

/// A refresh is one publication: if any release of it fails, the API keeps serving the previous
/// publication entirely (its releases and its date and provenance), never a mix of both.
#[tokio::test(flavor = "multi_thread")]
async fn a_failed_refresh_leaves_the_previous_publication_in_force() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let archived = release::read_release_entries(&fixture_dir())
        .unwrap()
        .into_iter()
        .find(|e| e.id == "geneva" && !current(&e.release))
        .unwrap();
    // Publication A: Geneva on its old release, no Brussels, an earlier date.
    let first = scratch_copy("publication-a");
    let mut manifest: serde_json::Value =
        serde_json::from_slice(&std::fs::read(first.join("manifest.json")).unwrap()).unwrap();
    manifest["publishedAt"] = "2026-01-01T00:00:00.000Z".into();
    let datasets = manifest["datasets"].as_array_mut().unwrap();
    datasets.retain(|d| d["id"] != "brussels");
    for d in datasets.iter_mut() {
        if d["id"] == "geneva" {
            *d = archived.meta.clone();
        }
    }
    std::fs::write(first.join("manifest.json"), manifest.to_string()).unwrap();
    db.import(first.clone(), false).await.unwrap();
    let router = db.router();
    let before = get(&router, "/api/v1/manifest").await.json;
    assert_eq!(before["publishedAt"], "2026-01-01T00:00:00.000Z");

    // Publication B: Geneva moves to its new release, Brussels is added but corrupted.
    let second = scratch_copy("publication-b");
    let brussels = release::read_manifest(&second)
        .unwrap()
        .datasets
        .into_iter()
        .find(|d| d.id == "brussels")
        .unwrap();
    let shard = second
        .join("releases")
        .join(&brussels.release)
        .join("detail-2.bin");
    let mut bytes = std::fs::read(&shard).unwrap();
    bytes[10] ^= 1;
    std::fs::write(&shard, bytes).unwrap();
    assert!(db.import(second.clone(), false).await.is_err());

    let after = get(&db.router(), "/api/v1/manifest").await.json;
    assert_eq!(after, before, "a failed refresh changed the publication");
    let geneva = count(
        &db,
        &format!(
            "SELECT count(*) FROM atlas.active_releases WHERE release = '{}'",
            archived.release
        ),
    )
    .await;
    assert_eq!(
        geneva, 1,
        "Geneva must stay on the previous publication's release"
    );
    for dir in [first, second] {
        let _ = std::fs::remove_dir_all(dir);
    }
    db.drop_database().await;
}

fn current(release: &str) -> bool {
    release::read_manifest(&fixture_dir())
        .unwrap()
        .datasets
        .iter()
        .any(|d| d.release == release)
}
