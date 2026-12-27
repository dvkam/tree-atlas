//! HTTP API tests against a real PostgreSQL with the fixture catalogue imported.

mod common;

use axum::body::Body;
use axum::http::header::{
    ACCEPT_ENCODING, ACCESS_CONTROL_EXPOSE_HEADERS, CACHE_CONTROL, CONTENT_ENCODING,
    CONTENT_LENGTH, ETAG, IF_NONE_MATCH, RETRY_AFTER, VARY,
};
use axum::http::{Request, StatusCode};
use common::{TestDb, expected, fixture_dir, get, post, post_raw};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use tower::ServiceExt;
use tree_atlas_backend::api::HttpSettings;
use tree_atlas_backend::db::Settings;
use tree_atlas_backend::release::{self, Record};

const WORLD: [f64; 4] = [-180.0, -90.0, 180.0, 90.0];

async fn setup() -> Option<TestDb> {
    let db = TestDb::create().await?;
    db.import(fixture_dir(), true)
        .await
        .expect("fixture import");
    Some(db)
}

fn ids(items: &Value) -> Vec<String> {
    items
        .as_array()
        .expect("items")
        .iter()
        .map(|i| i["sourceId"].as_str().expect("sourceId").to_owned())
        .collect()
}

/// Every answer in expected.json was produced by the static engine (`loadInventory`).
#[tokio::test(flavor = "multi_thread")]
async fn answers_like_the_static_engine() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let mut compared = 0;
    for release in expected().as_array().unwrap() {
        let (dataset, name) = (&release["dataset"], &release["release"]);
        for case in release["queries"].as_array().unwrap() {
            let body = json!({"dataset": dataset, "release": name, "q": case["q"], "area": case["area"],
                              "viewport": WORLD, "zoom": 0, "offset": 0, "limit": 10});
            let first = post(&router, "/api/v1/query", &body).await;
            assert_eq!(first.status, StatusCode::OK, "{body} -> {}", first.json);
            assert_eq!(first.json["total"], case["total"], "total of {body}");
            assert_eq!(
                ids(&first.json["items"]),
                ids_of(&case["first"]),
                "first page of {body}"
            );
            let mut body = body;
            body["offset"] = case["lastOffset"].clone();
            body["limit"] = json!(5);
            let last = post(&router, "/api/v1/query", &body).await;
            assert_eq!(
                ids(&last.json["items"]),
                ids_of(&case["last"]),
                "last page of {body}"
            );
            compared += 3;
        }
        for case in release["suggestions"].as_array().unwrap() {
            let body = json!({"dataset": dataset, "release": name, "q": case["q"]});
            let reply = post(&router, "/api/v1/suggest", &body).await;
            assert_eq!(reply.json["values"], case["values"], "suggest {body}");
            compared += 1;
        }
        for case in release["details"].as_array().unwrap() {
            let body = json!({"dataset": dataset, "release": name, "sourceId": case["sourceId"]});
            let reply = post(&router, "/api/v1/detail", &body).await;
            assert_eq!(reply.json["tree"], case["tree"], "detail {body}");
            compared += 1;
        }
    }
    assert!(compared > 1000, "compared {compared}");
    db.drop_database().await;
}

fn ids_of(list: &Value) -> Vec<String> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect()
}

/// PR #23 shifted 4.62 % of Porto coordinates by one unit in the last place. Every record of
/// every fixture release must come back bit for bit, in details and in summaries.
#[tokio::test(flavor = "multi_thread")]
async fn coordinates_and_records_round_trip_exactly() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let manifest = release::read_manifest(&fixture_dir()).unwrap();
    let mut entries = manifest.datasets;
    entries.extend(
        release::read_release_entries(&fixture_dir())
            .unwrap()
            .into_iter()
            .filter(|e| e.release.starts_with("geneva-") && !entries_contains(&e.release)),
    );
    let mut checked = 0;
    for entry in &entries {
        let mut records: Vec<Record> = Vec::new();
        release::stream_release(&fixture_dir(), entry, &mut |r| {
            records.push(r);
            Ok(())
        })
        .unwrap();
        for record in &records {
            let reply = post(
                &router,
                "/api/v1/detail",
                &json!({"dataset": entry.id, "release": entry.release, "sourceId": record.source_id}),
            )
            .await;
            assert_eq!(reply.json["tree"], record.canonical, "{}", record.source_id);
            if let Some((lon, lat)) = record.position {
                let position = &reply.json["tree"]["position"];
                assert_eq!(position[0].as_f64().unwrap().to_bits(), lon.to_bits());
                assert_eq!(position[1].as_f64().unwrap().to_bits(), lat.to_bits());
            }
            checked += 1;
        }
    }
    assert!(checked > 1500);

    // The regression value itself, through the detail, a summary and the database column.
    let porto = &entries.iter().find(|e| e.id == "porto").unwrap().release;
    let detail = get(
        &router,
        &format!("/api/v1/datasets/porto/{porto}/trees/10012"),
    )
    .await;
    assert_eq!(
        detail.json["tree"]["position"][1]
            .as_f64()
            .unwrap()
            .to_bits(),
        41.171260593805364f64.to_bits()
    );
    let query = post(
        &router,
        "/api/v1/query",
        &json!({"dataset": "porto", "release": porto, "q": "10012", "viewport": WORLD, "zoom": 0}),
    )
    .await;
    assert_eq!(query.json["total"], 1);
    assert_eq!(
        query.json["items"][0]["position"][1]
            .as_f64()
            .unwrap()
            .to_bits(),
        41.171260593805364f64.to_bits()
    );
    let client = db.client().await;
    let row = client
        .query_one(
            "SELECT r.lat FROM atlas.records r JOIN atlas.releases x ON x.key = r.release_key
             WHERE x.release = $1 AND r.source_id = '10012'",
            &[porto],
        )
        .await
        .unwrap();
    assert_eq!(
        row.get::<_, f64>(0).to_bits(),
        41.171260593805364f64.to_bits()
    );
    db.drop_database().await;
}

fn entries_contains(release: &str) -> bool {
    release::read_manifest(&fixture_dir())
        .unwrap()
        .datasets
        .iter()
        .any(|d| d.release == release)
}

#[tokio::test(flavor = "multi_thread")]
async fn manifest_order_metadata_and_cache_headers() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let manifest = get(&router, "/api/v1/manifest").await;
    assert_eq!(manifest.status, StatusCode::OK);
    let order: Vec<&str> = manifest.json["datasets"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["id"].as_str().unwrap())
        .collect();
    // The curated manifest order, not alphabetical.
    assert_eq!(order, ["vienna", "geneva", "porto", "brussels"]);
    assert_eq!(
        manifest.headers[CACHE_CONTROL],
        "public, max-age=60, must-revalidate"
    );
    let static_manifest: Value =
        serde_json::from_slice(&std::fs::read(fixture_dir().join("manifest.json")).unwrap())
            .unwrap();
    assert_eq!(manifest.json["datasets"], static_manifest["datasets"]);

    let porto = manifest.json["datasets"][2]["release"]
        .as_str()
        .unwrap()
        .to_owned();
    let meta = get(&router, &format!("/api/v1/datasets/porto/{porto}")).await;
    assert_eq!(meta.status, StatusCode::OK);
    assert_eq!(
        meta.headers[CACHE_CONTROL],
        "public, max-age=86400, stale-while-revalidate=3600"
    );
    assert_eq!(meta.json, static_manifest["datasets"][2]);

    let archived = release::read_release_entries(&fixture_dir())
        .unwrap()
        .into_iter()
        .find(|e| e.id == "geneva" && !entries_contains(&e.release))
        .unwrap();
    let old = get(
        &router,
        &format!("/api/v1/datasets/geneva/{}", archived.release),
    )
    .await;
    assert_eq!(
        old.status,
        StatusCode::OK,
        "archived releases stay servable for saved links"
    );

    let missing = get(&router, "/api/v1/datasets/porto/porto-0000000000000000").await;
    assert_eq!(missing.status, StatusCode::NOT_FOUND);
    assert_eq!(missing.json["error"]["code"], "release_not_found");
    assert_eq!(missing.headers[CACHE_CONTROL], "no-store");
    let other_city = get(&router, &format!("/api/v1/datasets/vienna/{porto}")).await;
    assert_eq!(other_city.status, StatusCode::NOT_FOUND);

    let suggest = get(
        &router,
        &format!("/api/v1/suggest?dataset=porto&release={porto}&q=tilia"),
    )
    .await;
    assert_eq!(suggest.status, StatusCode::OK);
    assert_eq!(
        suggest.headers[CACHE_CONTROL],
        "public, max-age=86400, stale-while-revalidate=3600"
    );
    let query = get(
        &router,
        &format!(
            "/api/v1/query?dataset=porto&release={porto}&q=tilia&viewport=-180,-90,180,90&zoom=3"
        ),
    )
    .await;
    assert_eq!(query.status, StatusCode::OK);
    assert_eq!(
        query.headers[CACHE_CONTROL],
        "public, max-age=86400, stale-while-revalidate=3600"
    );
    let detail = get(
        &router,
        &format!("/api/v1/datasets/porto/{porto}/trees/10012"),
    )
    .await;
    assert_eq!(detail.status, StatusCode::OK);
    assert_eq!(
        detail.headers[CACHE_CONTROL],
        "public, max-age=86400, stale-while-revalidate=3600"
    );
    let posted = post(
        &router,
        "/api/v1/query",
        &json!({"dataset": "porto", "release": porto, "q": "tilia", "viewport": WORLD, "zoom": 3}),
    )
    .await;
    assert_eq!(query.json["total"], posted.json["total"]);
    assert_eq!(query.json["items"], posted.json["items"]);
    assert_eq!(posted.headers[CACHE_CONTROL], "no-store");

    let live = get(&router, "/api/health/live").await;
    assert_eq!(live.json["status"], "up");
    let ready = get(&router, "/api/health").await;
    assert_eq!(ready.status, StatusCode::OK);
    assert_eq!(ready.json["database"]["reachable"], true);
    assert_eq!(ready.json["database"]["activeReleases"], 4);
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn rejects_bad_requests_with_json_errors() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let porto = release::read_manifest(&fixture_dir()).unwrap().datasets[2]
        .release
        .clone();
    let base = json!({"dataset": "porto", "release": porto, "q": "", "viewport": WORLD, "zoom": 0});
    let with = |key: &str, value: Value| {
        let mut body = base.clone();
        body[key] = value;
        body
    };
    let cases = [
        (
            with("q", json!("x".repeat(501))),
            StatusCode::BAD_REQUEST,
            "query_too_long",
        ),
        (
            with("limit", json!(0)),
            StatusCode::BAD_REQUEST,
            "invalid_pagination",
        ),
        (
            with("limit", json!(101)),
            StatusCode::BAD_REQUEST,
            "invalid_pagination",
        ),
        (
            with("offset", json!(-1)),
            StatusCode::BAD_REQUEST,
            "invalid_pagination",
        ),
        (
            with("zoom", json!(25)),
            StatusCode::BAD_REQUEST,
            "invalid_zoom",
        ),
        (
            with("viewport", json!([10, 0, 5, 1])),
            StatusCode::BAD_REQUEST,
            "invalid_bounds",
        ),
        (
            with("area", json!([-181, 0, 5, 1])),
            StatusCode::BAD_REQUEST,
            "invalid_bounds",
        ),
        (
            with("dataset", json!("Porto")),
            StatusCode::BAD_REQUEST,
            "invalid_identifier",
        ),
        (
            with("extra", json!(1)),
            StatusCode::BAD_REQUEST,
            "invalid_json",
        ),
        (
            with("q", json!(null)),
            StatusCode::BAD_REQUEST,
            "invalid_json",
        ),
        (
            with("release", json!("porto-0000000000000000")),
            StatusCode::NOT_FOUND,
            "release_not_found",
        ),
    ];
    for (body, status, code) in cases {
        let reply = post(&router, "/api/v1/query", &body).await;
        assert_eq!(reply.status, status, "{body}");
        assert_eq!(reply.json["error"]["code"], code, "{body}");
    }
    let broken = post_raw(&router, "/api/v1/query", "{\"dataset\":").await;
    assert_eq!(broken.status, StatusCode::BAD_REQUEST);
    assert_eq!(broken.json["error"]["code"], "invalid_json");
    let huge = post_raw(&router, "/api/v1/query", vec![b' '; 100 * 1024]).await;
    assert_eq!(huge.status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(huge.json["error"]["code"], "payload_too_large");
    let unknown = get(&router, "/api/v2/query").await;
    assert_eq!(unknown.status, StatusCode::NOT_FOUND);
    assert_eq!(unknown.json["error"]["code"], "not_found");
    let data = get(&router, "/data/releases/x/detail-0.bin").await;
    assert_eq!(
        data.status,
        StatusCode::NOT_FOUND,
        "no SPA fallback for data paths"
    );
    let wrong_method = get(&router, "/api/v1/detail").await;
    assert_eq!(wrong_method.status, StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(wrong_method.json["error"]["code"], "method_not_allowed");

    // The static engine answers lone surrogates and NUL with no results, not an error.
    for term in ["\\ud800", "a\\udfffb", "\\u0000", "tilia\\u0000"] {
        let raw = format!(
            "{{\"dataset\":\"porto\",\"release\":\"{porto}\",\"q\":\"{term}\",\"viewport\":[-180,-90,180,90],\"zoom\":0}}"
        );
        let reply = post_raw(&router, "/api/v1/query", raw).await;
        assert_eq!(reply.status, StatusCode::OK, "{term}");
        assert_eq!(reply.json["total"], 0, "{term}");
        let raw = format!("{{\"dataset\":\"porto\",\"release\":\"{porto}\",\"q\":\"ti{term}\"}}");
        let reply = post_raw(&router, "/api/v1/suggest", raw).await;
        assert_eq!(reply.json["values"], json!([]), "{term}");
        let raw =
            format!("{{\"dataset\":\"porto\",\"release\":\"{porto}\",\"sourceId\":\"{term}\"}}");
        let reply = post_raw(&router, "/api/v1/detail", raw).await;
        assert_eq!(reply.json["tree"], Value::Null, "{term}");
    }
    db.drop_database().await;
}

/// Markers partition the viewport's located matches exactly, and cluster members agree.
#[tokio::test(flavor = "multi_thread")]
async fn markers_conserve_counts() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let brussels = release::read_manifest(&fixture_dir()).unwrap().datasets[3].clone();
    let [w, s, e, n] = brussels.bounds;
    let viewports = [
        (WORLD, 0.0),
        (brussels.bounds, 10.0),
        (brussels.bounds, 13.0),
        ([w, s, (w + e) / 2.0, (s + n) / 2.0], 14.0),
        ([w, s, w + (e - w) / 8.0, s + (n - s) / 8.0], 19.0),
        ([0.0, 0.0, 1.0, 1.0], 12.0),
    ];
    for q in ["", "tilia", "1", "bxl"] {
        for area in [None, Some([w, s, (w + e) / 2.0, n])] {
            for (viewport, zoom) in viewports {
                let body = json!({"dataset": "brussels", "release": brussels.release, "q": q,
                                  "area": area, "viewport": viewport, "zoom": zoom});
                let reply = post(&router, "/api/v1/query", &body).await;
                assert_eq!(reply.status, StatusCode::OK);
                let mut sum = 0;
                for marker in reply.json["markers"].as_array().unwrap() {
                    let position = if marker["kind"] == "tree" {
                        sum += 1;
                        &marker["tree"]["position"]
                    } else {
                        let count = marker["count"].as_i64().unwrap();
                        sum += count;
                        let mut members = body.clone();
                        members["cell"] = marker["cell"].clone();
                        let listed = post(&router, "/api/v1/cluster-members", &members).await;
                        assert_eq!(listed.json["total"].as_i64().unwrap(), count, "{members}");
                        // Never beyond the closest map zoom; at that zoom every group is listed.
                        assert!(marker["zoom"].as_i64().unwrap() <= 19);
                        if zoom >= 19.0 {
                            assert_eq!(marker["members"], true, "{marker}");
                        }
                        &marker["position"]
                    };
                    let (lon, lat) = (position[0].as_f64().unwrap(), position[1].as_f64().unwrap());
                    assert!(
                        lon >= viewport[0]
                            && lon <= viewport[2]
                            && lat >= viewport[1]
                            && lat <= viewport[3]
                    );
                }
                assert_eq!(
                    sum,
                    reply.json["viewportLocatedTotal"].as_i64().unwrap(),
                    "{body}"
                );
                // The same viewport as an area gives the same total.
                let mut as_area = body.clone();
                as_area["area"] = json!(viewport);
                if area.is_none() && viewport != WORLD {
                    let filtered = post(&router, "/api/v1/query", &as_area).await;
                    assert_eq!(
                        filtered.json["total"], reply.json["viewportLocatedTotal"],
                        "{as_area}"
                    );
                }
                assert!(reply.json["markers"].as_array().unwrap().len() <= 900);
                // A map that shows no part of the world: same results, no markers.
                let mut hidden = body.clone();
                hidden["viewport"] = Value::Null;
                let none = post(&router, "/api/v1/query", &hidden).await;
                assert_eq!(none.status, StatusCode::OK, "{hidden}");
                assert_eq!(none.json["total"], reply.json["total"]);
                assert_eq!(none.json["items"], reply.json["items"]);
                assert_eq!(none.json["markers"], json!([]));
                assert_eq!(none.json["viewportLocatedTotal"], 0);
            }
        }
    }
    db.drop_database().await;
}

/// The scenario from the review: a database that stops answering must not take the service
/// down, abandoned statements must stop running, and cheap lookups must keep working.
#[tokio::test(flavor = "multi_thread")]
async fn sheds_load_and_cancels_abandoned_statements() {
    let Some(db) = setup().await else { return };
    let settings = Settings {
        pool_max: 4,
        pool_wait: Duration::from_millis(300),
        statement_timeout: Duration::from_secs(30),
        search_concurrency: 1,
        search_queue_wait: Duration::from_millis(150),
        cache_bytes: 64 << 20,
    };
    let http = HttpSettings {
        request_timeout: Duration::from_millis(800),
        ..HttpSettings::default()
    };
    let (_, router) = db.service(settings, http);
    let manifest = release::read_manifest(&fixture_dir()).unwrap();
    let brussels = manifest.datasets[3].release.clone();
    let vienna = manifest.datasets[0].release.clone();
    // Warm the release metadata and geometry so only the term searches touch the locked table.
    let warm = post(
        &router,
        "/api/v1/query",
        &json!({"dataset": "brussels", "release": brussels, "viewport": WORLD, "zoom": 0}),
    )
    .await;
    assert_eq!(warm.status, StatusCode::OK);
    let vienna_detail = post(
        &router,
        "/api/v1/detail",
        &json!({"dataset": "vienna", "release": vienna, "sourceId": "W-0_0"}),
    )
    .await;
    assert_eq!(vienna_detail.status, StatusCode::OK);

    let locker = db.client().await;
    let key: i32 = locker
        .query_one(
            "SELECT key FROM atlas.releases WHERE release = $1",
            &[&brussels],
        )
        .await
        .unwrap()
        .get(0);
    locker.batch_execute("BEGIN").await.unwrap();
    locker
        .batch_execute(&format!(
            "LOCK TABLE atlas.records_{key} IN ACCESS EXCLUSIVE MODE"
        ))
        .await
        .unwrap();

    let started = Instant::now();
    let mut requests = Vec::new();
    for term in ["1", "2", "3", "4", "5", "6", "7", "8"] {
        let router = router.clone();
        let body = json!({"dataset": "brussels", "release": brussels, "q": term, "viewport": WORLD, "zoom": 0});
        requests.push(tokio::spawn(async move {
            post(&router, "/api/v1/query", &body).await
        }));
    }
    // A cheap lookup on another release still answers while the searches are stuck.
    let detail_started = Instant::now();
    let detail = post(
        &router,
        "/api/v1/detail",
        &json!({"dataset": "vienna", "release": vienna, "sourceId": "W-1_1"}),
    )
    .await;
    assert_eq!(detail.status, StatusCode::OK);
    assert!(
        detail_started.elapsed() < Duration::from_millis(500),
        "{:?}",
        detail_started.elapsed()
    );

    let mut statuses = Vec::new();
    for request in requests {
        let reply = request.await.unwrap();
        if reply.status == StatusCode::SERVICE_UNAVAILABLE {
            assert_eq!(reply.headers[RETRY_AFTER], "1");
            assert_eq!(reply.json["error"]["code"], "overloaded");
        } else {
            assert_eq!(reply.status, StatusCode::GATEWAY_TIMEOUT, "{}", reply.json);
            assert_eq!(reply.json["error"]["code"], "request_timeout");
        }
        statuses.push(reply.status);
    }
    assert!(
        started.elapsed() < Duration::from_secs(3),
        "{:?}",
        started.elapsed()
    );
    assert!(statuses.contains(&StatusCode::SERVICE_UNAVAILABLE));
    assert!(statuses.contains(&StatusCode::GATEWAY_TIMEOUT));

    // Timed-out requests cancelled their statements: nothing of ours is still running.
    let mut running = i64::MAX;
    for _ in 0..40 {
        // The lock must stay open, but PostgreSQL snapshots pg_stat_activity
        // inside that transaction. Observe cancellation afresh on each poll.
        locker
            .batch_execute("SELECT pg_stat_clear_snapshot()")
            .await
            .unwrap();
        running = locker
            .query_one(
                "SELECT count(*) FROM pg_stat_activity
                 WHERE datname = current_database() AND application_name = 'tree-atlas-server'
                   AND state = 'active'",
                &[],
            )
            .await
            .unwrap()
            .get(0);
        if running == 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(running, 0, "abandoned statements are still running");

    locker.batch_execute("ROLLBACK").await.unwrap();
    let recovered = post(
        &router,
        "/api/v1/query",
        &json!({"dataset": "brussels", "release": brussels, "q": "1", "viewport": WORLD, "zoom": 0}),
    )
    .await;
    assert_eq!(recovered.status, StatusCode::OK, "{}", recovered.json);
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn statement_timeout_answers_503() {
    let Some(db) = setup().await else { return };
    let settings = Settings {
        statement_timeout: Duration::from_millis(200),
        ..Settings::default()
    };
    let (_, router) = db.service(settings, HttpSettings::default());
    let brussels = release::read_manifest(&fixture_dir()).unwrap().datasets[3]
        .release
        .clone();
    let warm = post(
        &router,
        "/api/v1/query",
        &json!({"dataset": "brussels", "release": brussels, "viewport": WORLD, "zoom": 0}),
    )
    .await;
    assert_eq!(warm.status, StatusCode::OK);
    let locker = db.client().await;
    locker
        .batch_execute("BEGIN; LOCK TABLE atlas.records IN ACCESS EXCLUSIVE MODE")
        .await
        .unwrap();
    let started = Instant::now();
    let reply = post(
        &router,
        "/api/v1/query",
        &json!({"dataset": "brussels", "release": brussels, "q": "9", "viewport": WORLD, "zoom": 0}),
    )
    .await;
    assert_eq!(reply.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(reply.json["error"]["code"], "query_timeout");
    assert!(started.elapsed() < Duration::from_secs(2));
    locker.batch_execute("ROLLBACK").await.unwrap();
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn health_separates_process_from_database() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let mut unreachable = db.config.clone();
    unreachable.port(1);
    let service = tree_atlas_backend::db::AtlasDb::new(
        unreachable,
        Settings {
            pool_wait: Duration::from_millis(200),
            ..Settings::default()
        },
    )
    .unwrap();
    let router = tree_atlas_backend::api::build_router(
        tree_atlas_backend::api::AppState {
            db: service,
            enable_stats: false,
            readiness: tree_atlas_backend::startup::ReadinessFlag::new(
                tree_atlas_backend::startup::Readiness::Ready,
            ),
        },
        &HttpSettings::default(),
    );
    let live = get(&router, "/api/health/live").await;
    assert_eq!(live.status, StatusCode::OK);
    let ready = get(&router, "/api/health").await;
    assert_eq!(ready.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(ready.json["database"]["reachable"], false);
    let stats = get(&router, "/api/stats").await;
    assert_eq!(stats.status, StatusCode::NOT_FOUND);
    db.drop_database().await;
}

/// A request that times out must never cancel or delay another request's statement. The
/// abandoned searches finish just as their cancels are sent (the lock is released at the request
/// timeout), while detail lookups keep using the same small pool.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn abandoned_statements_never_hit_other_requests() {
    let Some(db) = setup().await else { return };
    let settings = Settings {
        pool_max: 4,
        pool_wait: Duration::from_secs(2),
        statement_timeout: Duration::from_secs(30),
        // Searches may hold at most half of the pool, as with the defaults (4 of 16), so cheap
        // lookups always find a connection.
        search_concurrency: 2,
        search_queue_wait: Duration::from_secs(2),
        cache_bytes: 64 << 20,
    };
    let http = HttpSettings {
        request_timeout: Duration::from_millis(300),
        ..HttpSettings::default()
    };
    let (_, router) = db.service(settings, http);
    let manifest = release::read_manifest(&fixture_dir()).unwrap();
    let brussels = manifest.datasets[3].release.clone();
    let vienna = manifest.datasets[0].release.clone();
    let warm = json!({"dataset": "brussels", "release": brussels, "viewport": WORLD, "zoom": 0});
    assert_eq!(
        post(&router, "/api/v1/query", &warm).await.status,
        StatusCode::OK
    );
    let locker = db.client().await;
    let key: i32 = locker
        .query_one(
            "SELECT key FROM atlas.releases WHERE release = $1",
            &[&brussels],
        )
        .await
        .unwrap()
        .get(0);
    let mut failures = Vec::new();
    let mut details = 0;
    for round in 0..24 {
        locker.batch_execute("BEGIN").await.unwrap();
        locker
            .batch_execute(&format!(
                "LOCK TABLE atlas.records_{key} IN ACCESS EXCLUSIVE MODE"
            ))
            .await
            .unwrap();
        let mut searches = Vec::new();
        for i in 0..8 {
            let router = router.clone();
            let body = json!({"dataset": "brussels", "release": brussels,
                              "q": format!("{}{}", round, i), "viewport": WORLD, "zoom": 0});
            searches.push(tokio::spawn(async move {
                post(&router, "/api/v1/query", &body).await
            }));
        }
        let lookups: Vec<_> = (0..3)
            .map(|worker| {
                let router = router.clone();
                let vienna = vienna.clone();
                tokio::spawn(async move {
                    let mut statuses = Vec::new();
                    let started = Instant::now();
                    while started.elapsed() < Duration::from_millis(700) {
                        let body = json!({"dataset": "vienna", "release": vienna,
                                          "sourceId": format!("W-{}_{}", worker % 7, worker)});
                        statuses.push(post(&router, "/api/v1/detail", &body).await.status);
                    }
                    statuses
                })
            })
            .collect();
        tokio::time::sleep(Duration::from_millis(290)).await;
        locker.batch_execute("ROLLBACK").await.unwrap();
        for search in searches {
            let status = search.await.unwrap().status;
            assert!(
                status == StatusCode::OK || status == StatusCode::GATEWAY_TIMEOUT,
                "{status}"
            );
        }
        for lookup in lookups {
            for status in lookup.await.unwrap() {
                details += 1;
                if status != StatusCode::OK {
                    failures.push((round, status));
                }
            }
        }
    }
    assert!(details > 50, "only {details} detail lookups ran");
    assert!(
        failures.is_empty(),
        "{} of {details} detail lookups failed: {failures:?}",
        failures.len()
    );
    db.drop_database().await;
}

/// A database that accepts connections but never answers must not keep the server from
/// answering liveness, and nothing is served until the schema is verified.
#[tokio::test(flavor = "multi_thread")]
async fn an_unresponsive_database_never_blocks_liveness() {
    use tree_atlas_backend::startup::{self, CheckError, Readiness, ReadinessFlag};
    let silent = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = silent.local_addr().unwrap().port();
    tokio::spawn(async move {
        let mut held = Vec::new();
        while let Ok((socket, _)) = silent.accept().await {
            held.push(socket);
        }
    });
    let config: tokio_postgres::Config = format!("postgres://atlas@127.0.0.1:{port}/atlas")
        .parse()
        .unwrap();
    let started = Instant::now();
    let check = startup::check_once(&config, Duration::from_millis(300)).await;
    assert!(
        matches!(check, Err(CheckError::Unreachable(_))),
        "{check:?}"
    );
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "{:?}",
        started.elapsed()
    );

    let readiness = ReadinessFlag::new(Readiness::Starting);
    startup::watch_schema(
        config.clone(),
        readiness.clone(),
        Duration::from_millis(300),
        Duration::from_millis(200),
    );
    let service = tree_atlas_backend::db::AtlasDb::new(
        config,
        Settings {
            pool_wait: Duration::from_millis(200),
            ..Settings::default()
        },
    )
    .unwrap();
    let router = tree_atlas_backend::api::build_router(
        tree_atlas_backend::api::AppState {
            db: service,
            enable_stats: false,
            readiness: readiness.clone(),
        },
        &HttpSettings::default(),
    );
    let started = Instant::now();
    let live = get(&router, "/api/health/live").await;
    assert_eq!(live.status, StatusCode::OK);
    let ready = get(&router, "/api/health").await;
    assert_eq!(ready.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(ready.json["status"], "starting");
    let data = get(&router, "/api/v1/manifest").await;
    assert_eq!(data.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(data.json["error"]["code"], "not_ready");
    assert!(
        started.elapsed() < Duration::from_millis(500),
        "{:?}",
        started.elapsed()
    );
    tokio::time::sleep(Duration::from_millis(800)).await;
    assert_eq!(readiness.get(), Readiness::Starting);
}

/// A database with another schema version is detected and never served.
#[tokio::test(flavor = "multi_thread")]
async fn a_mismatched_schema_is_reported_and_not_served() {
    use tree_atlas_backend::startup::{self, CheckError, Readiness, ReadinessFlag};
    let Some(db) = setup().await else { return };
    assert!(
        startup::check_once(&db.config, Duration::from_secs(5))
            .await
            .is_ok()
    );
    db.client()
        .await
        .batch_execute("UPDATE atlas.schema_version SET version = 4")
        .await
        .unwrap();
    let check = startup::check_once(&db.config, Duration::from_secs(5)).await;
    assert!(matches!(check, Err(CheckError::Mismatch(_))), "{check:?}");
    let readiness = ReadinessFlag::new(Readiness::Starting);
    startup::watch_schema(
        db.config.clone(),
        readiness.clone(),
        Duration::from_secs(5),
        Duration::from_millis(100),
    );
    let (service, _) = db.service(Settings::default(), HttpSettings::default());
    let router = tree_atlas_backend::api::build_router(
        tree_atlas_backend::api::AppState {
            db: service,
            enable_stats: false,
            readiness: readiness.clone(),
        },
        &HttpSettings::default(),
    );
    for _ in 0..50 {
        if readiness.get() == Readiness::SchemaMismatch {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let data = get(&router, "/api/v1/manifest").await;
    assert_eq!(data.status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(data.json["error"]["code"], "schema_mismatch");
    assert_eq!(
        get(&router, "/api/health").await.json["status"],
        "schema_mismatch"
    );
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn null_viewport_preserves_filtered_totals_and_order() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let manifest = release::read_manifest(&fixture_dir()).unwrap();
    // Brussels has unlocated trees, Vienna has none. A world area excludes unlocated rows.
    for index in [0, 3] {
        let entry = &manifest.datasets[index];
        for (q, area) in [
            ("", None),
            ("a", None),
            ("a", Some(WORLD)),
            ("", Some(WORLD)),
        ] {
            let mut body = json!({"dataset":entry.id,"release":entry.release,"q":q,"area":area,
                "viewport":WORLD,"zoom":11,"offset":30,"limit":10});
            let reference = post(&router, "/api/v1/query", &body).await;
            assert_eq!(reference.status, StatusCode::OK);
            body["viewport"] = Value::Null;
            for markers in [false, true] {
                body["includeMarkers"] = json!(markers);
                let reply = post(&router, "/api/v1/query", &body).await;
                assert_eq!(reply.status, StatusCode::OK);
                for field in ["total", "locatedTotal", "items"] {
                    assert_eq!(
                        reply.json[field], reference.json[field],
                        "{field} of {body}"
                    );
                }
                assert_eq!(reply.json["viewportLocatedTotal"], 0);
                assert_eq!(reply.json["mapAggregated"], false);
                if markers {
                    assert_eq!(reply.json["markers"], json!([]));
                } else {
                    assert!(reply.json.get("markers").is_none());
                }
            }
        }
    }
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn slim_page_counts_are_scoped_to_the_exact_map_and_survive_cache_misses() {
    let Some(db) = setup().await else { return };
    let active = &release::read_manifest(&fixture_dir()).unwrap().datasets[1].release;
    let archive = release::read_release_entries(&fixture_dir())
        .unwrap()
        .into_iter()
        .find(|e| e.id == "geneva" && !entries_contains(&e.release))
        .unwrap();
    let base = json!({"dataset":"geneva","release":active,"q":"tilia","area":null,
        "viewport":[5.95,46.12,6.31,46.37],"zoom":0,"offset":5,"limit":5});
    // A disabled cache, a budget too small for one map entry, and a warm cache.
    for cache_bytes in [0, 256, 1 << 20] {
        let (service, router) = db.service(
            Settings {
                cache_bytes,
                ..Default::default()
            },
            HttpSettings::default(),
        );
        let mut baseline = None;
        for (field, value) in [
            ("offset", json!(5)),
            ("zoom", json!(19.25)),
            ("area", json!([6.0, 46.2, 6.2, 46.3])),
            ("viewport", json!([6.0, 46.2, 6.2, 46.3])),
            ("q", json!("")),
            ("release", json!(archive.release)),
            ("q", json!("TÍLIA")),
            ("limit", json!(10)),
            ("offset", json!(15)),
        ] {
            let mut body = base.clone();
            body[field] = value;
            body["includeMarkers"] = json!(false);
            let first = post(&router, "/api/v1/query", &body).await;
            let mut full = body.clone();
            full["includeMarkers"] = json!(true);
            let full = post(&router, "/api/v1/query", &full).await;
            let repeated = post(&router, "/api/v1/query", &body).await;
            assert_eq!(full.status, StatusCode::OK);
            assert!(full.json.get("markers").is_some());
            for slim in [first, repeated] {
                assert_eq!(slim.status, StatusCode::OK);
                assert!(slim.json.get("markers").is_none());
                for name in [
                    "dataset",
                    "release",
                    "total",
                    "locatedTotal",
                    "viewportLocatedTotal",
                    "items",
                    "mapAggregated",
                    "spatialReady",
                ] {
                    assert_eq!(slim.json[name], full.json[name], "{name} of {body}");
                }
            }
            if field == "offset" {
                baseline = Some(full.json["mapAggregated"].clone());
            }
            if field == "zoom" {
                assert_ne!(baseline.as_ref().unwrap(), &full.json["mapAggregated"]);
            }
        }
        assert!(service.stats_snapshot()["cacheBytes"].as_u64().unwrap() <= cache_bytes);
    }
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn query_omits_markers_when_include_markers_is_false() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let manifest = get(&router, "/api/v1/manifest").await;
    let brussels = manifest.json["datasets"][3]["release"]
        .as_str()
        .unwrap()
        .to_owned();

    let full = post(
        &router,
        "/api/v1/query",
        &json!({
            "dataset": "brussels",
            "release": brussels,
            "q": "",
            "viewport": WORLD,
            "zoom": 10,
            "offset": 0,
            "limit": 10
        }),
    )
    .await;
    assert!(!full.headers.contains_key(ACCESS_CONTROL_EXPOSE_HEADERS));
    let slim = post(
        &router,
        "/api/v1/query",
        &json!({
            "dataset": "brussels",
            "release": brussels,
            "q": "",
            "viewport": WORLD,
            "zoom": 10,
            "offset": 0,
            "limit": 10,
            "includeMarkers": false
        }),
    )
    .await;
    assert_eq!(full.status, StatusCode::OK);
    assert_eq!(slim.status, StatusCode::OK);
    assert!(full.json.get("markers").and_then(Value::as_array).is_some());
    assert!(slim.json.get("markers").is_none());
    for field in [
        "dataset",
        "release",
        "total",
        "locatedTotal",
        "viewportLocatedTotal",
        "mapAggregated",
        "spatialReady",
        "items",
    ] {
        assert_eq!(slim.json[field], full.json[field], "field {field}");
    }
    let slim_get = get(
        &router,
        &format!(
            "/api/v1/query?dataset=brussels&release={brussels}&viewport=-180,-90,180,90&zoom=10&offset=0&limit=10&includeMarkers=false"
        ),
    )
    .await;
    assert_eq!(slim_get.status, StatusCode::OK);
    assert!(slim_get.json.get("markers").is_none());
    assert_eq!(slim_get.json["items"], full.json["items"]);
    assert_eq!(slim_get.json["mapAggregated"], full.json["mapAggregated"]);

    let bad = post(
        &router,
        "/api/v1/query",
        &json!({
            "dataset": "brussels",
            "release": brussels,
            "viewport": WORLD,
            "zoom": 10,
            "includeMarkers": "false"
        }),
    )
    .await;
    assert_eq!(bad.status, StatusCode::BAD_REQUEST);
    db.drop_database().await;
}

/// Count actual encoded bodies from the HTTP stack. Include the first map request in both
/// totals, then compare reloading markers with retaining them for pages two and three.
#[tokio::test(flavor = "multi_thread")]
async fn pagination_wire_bytes() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let manifest = get(&router, "/api/v1/manifest").await;
    let release = manifest.json["datasets"][3]["release"].as_str().unwrap();

    for (viewport, zoom) in [
        ("-180,-90,180,90", 10),
        ("4.24,50.76,4.48,50.92", 12),
        ("4.24,50.76,4.48,50.92", 13),
    ] {
        for encoding in ["gzip", "br", "zstd"] {
            let page_bytes = async |offset: usize, markers: bool| {
                let option = if markers { "" } else { "&includeMarkers=false" };
                let url = format!(
                    "/api/v1/query?dataset=brussels&release={release}&viewport={viewport}&zoom={zoom}&offset={offset}&limit=30{option}"
                );
                let response = router
                    .clone()
                    .oneshot(
                        Request::get(url)
                            .header(ACCEPT_ENCODING, encoding)
                            .body(Body::empty())
                            .unwrap(),
                    )
                    .await
                    .unwrap();
                assert_eq!(response.status(), StatusCode::OK);
                assert_eq!(response.headers()[CONTENT_ENCODING], encoding);
                response
                    .into_body()
                    .collect()
                    .await
                    .unwrap()
                    .to_bytes()
                    .len()
            };
            let first = page_bytes(0, true).await;
            let full = first + page_bytes(30, true).await + page_bytes(60, true).await;
            let slim = first + page_bytes(30, false).await + page_bytes(60, false).await;
            eprintln!("Brussels zoom {zoom} {encoding}: {full} -> {slim} bytes");
            assert!(slim < full);
            if zoom == 13 {
                // Leave headroom for elapsedMs and codec variation. A ratio alone can hide a
                // regression that increases the size of both the full and slim responses.
                assert!(slim * 100 <= full * 55, "{encoding}: {full} -> {slim}");
                assert!(slim < 11_000, "{encoding}: {slim} bytes");
            }
        }
    }
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn manifest_and_release_support_etag_conditional_get() {
    let Some(db) = setup().await else { return };
    let router = db.router();
    let manifest = get(&router, "/api/v1/manifest").await;
    assert_eq!(manifest.status, StatusCode::OK);
    assert_eq!(manifest.headers[ACCESS_CONTROL_EXPOSE_HEADERS], "etag");
    let etag = manifest.headers[ETAG].to_str().unwrap().to_owned();
    assert!(etag.starts_with("W/\"") && etag.ends_with('"'));
    let strong_form = etag.strip_prefix("W/").unwrap().to_owned();

    for candidate in [
        etag.clone(),
        strong_form,
        format!("\"other\", {etag}"),
        "*".to_owned(),
    ] {
        let response = router
            .clone()
            .oneshot(
                Request::get("/api/v1/manifest")
                    .header(ACCEPT_ENCODING, "gzip")
                    .header(IF_NONE_MATCH, candidate)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(response.headers()[ACCESS_CONTROL_EXPOSE_HEADERS], "etag");
        assert_eq!(response.headers()[ETAG], etag.as_str());
        assert_eq!(
            response.headers().get_all(VARY),
            manifest.headers.get_all(VARY)
        );
        assert!(!response.headers().contains_key(CONTENT_ENCODING));
        assert!(!response.headers().contains_key(CONTENT_LENGTH));
        assert_eq!(
            response.headers()[CACHE_CONTROL],
            "public, max-age=60, must-revalidate"
        );
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        assert!(bytes.is_empty());
    }

    let miss = router
        .clone()
        .oneshot(
            Request::get("/api/v1/manifest")
                .header(ACCEPT_ENCODING, "gzip")
                .header(IF_NONE_MATCH, "\"stale-etag\"")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(miss.status(), StatusCode::OK);
    assert_eq!(miss.headers()[ETAG], etag.as_str());
    assert_eq!(miss.headers()[CONTENT_ENCODING], "gzip");
    assert_eq!(miss.headers().get_all(VARY), manifest.headers.get_all(VARY));

    let porto = manifest.json["datasets"][2]["release"]
        .as_str()
        .unwrap()
        .to_owned();
    let release_path = format!("/api/v1/datasets/porto/{porto}");
    let rel = get(&router, &release_path).await;
    assert_eq!(rel.status, StatusCode::OK);
    let rel_etag = rel.headers[ETAG].to_str().unwrap().to_owned();
    let rel_304 = router
        .clone()
        .oneshot(
            Request::get(&release_path)
                .header(IF_NONE_MATCH, rel_etag.as_str())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(rel_304.status(), StatusCode::NOT_MODIFIED);
    assert_eq!(rel_304.headers()[ACCESS_CONTROL_EXPOSE_HEADERS], "etag");
    assert_eq!(rel_304.headers()[ETAG], rel_etag.as_str());
    assert_eq!(rel_304.headers().get_all(VARY), rel.headers.get_all(VARY));
    assert!(!rel_304.headers().contains_key(CONTENT_LENGTH));
    assert_eq!(
        rel_304.headers()[CACHE_CONTROL],
        "public, max-age=86400, stale-while-revalidate=3600"
    );
    assert!(
        rel_304
            .into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .is_empty()
    );
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn identical_cameras_share_a_scan_but_not_page_summaries() {
    let Some(db) = setup().await else { return };
    let (service, router) = db.service(Settings::default(), HttpSettings::default());
    let release = &release::read_manifest(&fixture_dir()).unwrap().datasets[1].release;
    let base = json!({"dataset":"geneva","release":release,"q":"tilia","area":null,
        "viewport":[5.95,46.12,6.31,46.37],"zoom":11,"offset":0,"limit":1});
    let mut second = base.clone();
    second["offset"] = json!(1);
    second["q"] = json!("TÍLIA");
    let (a, b) = tokio::join!(
        post(&router, "/api/v1/query", &base),
        post(&router, "/api/v1/query", &second)
    );
    assert_eq!(a.status, StatusCode::OK);
    assert_eq!(b.status, StatusCode::OK);
    assert_ne!(a.json["items"], b.json["items"]);
    assert_eq!(a.json["markers"], b.json["markers"]);
    assert_eq!(service.stats_snapshot()["mapScans"], 1);
    for (i, (field, value)) in [
        ("viewport", json!([5.95, 46.12, 6.310001, 46.37])),
        ("zoom", json!(11.1)),
        ("area", json!([6.0, 46.2, 6.2, 46.3])),
        ("q", json!("acer")),
    ]
    .into_iter()
    .enumerate()
    {
        let mut changed = base.clone();
        changed[field] = value;
        let response = post(&router, "/api/v1/query", &changed).await;
        assert_eq!(response.status, StatusCode::OK);
        assert_eq!(service.stats_snapshot()["mapScans"], i + 2);
    }
    db.drop_database().await;
}

#[tokio::test]
async fn separate_archive_mount_cannot_shadow_the_app_catalogue() {
    let Some(db) = setup().await else { return };
    let archive = fixture_dir();
    let release = &release::read_manifest(&archive).unwrap().datasets[0].release;
    let app = std::env::temp_dir().join(format!("atlas-app-{}", db.name));
    std::fs::create_dir(&app).unwrap();
    std::fs::create_dir(app.join("data")).unwrap();
    std::fs::write(app.join("data/manifest.json"), r#"{"pinned":true}"#).unwrap();
    std::fs::write(app.join("index.html"), "application").unwrap();
    let (_, router) = db.service(
        Settings::default(),
        HttpSettings {
            static_dir: Some(app.clone()),
            archive_dir: Some(archive),
            ..HttpSettings::default()
        },
    );
    let catalogue = get(&router, "/data/manifest.json").await;
    assert_eq!(catalogue.status, StatusCode::OK);
    assert_eq!(catalogue.json, json!({"pinned":true}));
    let saved = get(&router, &format!("/data/releases/{release}/dataset.json")).await;
    assert_eq!(saved.status, StatusCode::OK);
    assert_eq!(saved.json["release"], *release);
    for path in [
        "/data/releases/missing/dataset.json",
        "/data/provenance/missing.json",
        "/data/missing.json",
    ] {
        assert_eq!(get(&router, path).await.status, StatusCode::NOT_FOUND);
    }
    std::fs::remove_dir_all(&app).unwrap();
    db.drop_database().await;
}

#[tokio::test]
async fn asset_variants_respect_negotiation_and_do_not_shadow_data() {
    let Some(db) = setup().await else { return };
    let app = std::env::temp_dir().join(format!("atlas-assets-{}", db.name));
    std::fs::create_dir_all(app.join("assets")).unwrap();
    std::fs::create_dir_all(app.join("data")).unwrap();
    // Sentinels identify the exact selected file. The build verifies codec round trips.
    for (suffix, body) in [("", "original"), (".br", "brotli"), (".gz", "gzip")] {
        std::fs::write(app.join(format!("assets/a.js{suffix}")), body).unwrap();
    }
    std::fs::write(app.join("index.html"), "application").unwrap();
    std::fs::write(app.join("data/manifest.json"), "{}").unwrap();
    std::fs::write(app.join("data/manifest.json.br"), "stale").unwrap();
    for compression in [true, false] {
        let (_, router) = db.service(
            Settings::default(),
            HttpSettings {
                compression,
                static_dir: Some(app.clone()),
                ..HttpSettings::default()
            },
        );
        for (accept, body, encoding) in [
            ("identity", "original", None),
            ("br, gzip, zstd", "brotli", Some("br")),
            ("gzip, br;q=0", "gzip", Some("gzip")),
            ("gzip;q=0, br;q=0", "original", None),
        ] {
            let response = router
                .clone()
                .oneshot(
                    Request::builder()
                        .uri("/assets/a.js")
                        .header(ACCEPT_ENCODING, accept)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            let headers = response.headers();
            assert!(headers.get_all(VARY).iter().any(|v| v == "accept-encoding"));
            assert!(
                headers[CACHE_CONTROL]
                    .to_str()
                    .unwrap()
                    .contains("immutable")
            );
            assert_eq!(
                headers.get(CONTENT_ENCODING).map(|v| v.to_str().unwrap()),
                if compression { encoding } else { None }
            );
            assert_eq!(
                response.into_body().collect().await.unwrap().to_bytes(),
                if compression { body } else { "original" }
            );
        }
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/data/manifest.json")
                    .header(ACCEPT_ENCODING, "br")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            response.into_body().collect().await.unwrap().to_bytes(),
            "{}"
        );
        let missing = router
            .oneshot(
                Request::builder()
                    .uri("/assets/gone.js")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(missing.status(), StatusCode::NOT_FOUND);
        assert!(
            missing.headers()[CACHE_CONTROL]
                .to_str()
                .unwrap()
                .contains("no-store")
        );
    }
    std::fs::remove_dir_all(&app).unwrap();
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn ordered_projections_match_uncached_pages_across_releases_and_overlapping_markers() {
    let Some(db) = setup().await else { return };
    let (_, cold) = db.service(
        Settings {
            cache_bytes: 0,
            ..Default::default()
        },
        HttpSettings::default(),
    );
    let (_, warm) = db.service(
        Settings {
            cache_bytes: 4 << 20,
            ..Default::default()
        },
        HttpSettings::default(),
    );
    let mut cases = Vec::new();
    for d in release::read_manifest(&fixture_dir())
        .unwrap()
        .datasets
        .into_iter()
        .take(3)
    {
        for (limit, offset, markers, zoom) in [
            (7, 0, true, 19),
            (5, 2, true, 19),
            (7, 0, false, 19),
            (7, 0, true, 0),
            (1, 0, true, 19),
        ] {
            let req = json!({"dataset":d.id,"release":d.release,"viewport":WORLD,"zoom":zoom,"includeMarkers":markers,"offset":offset,"limit":limit});
            let mut answer = post(&cold, "/api/v1/query", &req).await;
            assert_eq!(answer.status, StatusCode::OK);
            assert!(
                answer
                    .json
                    .as_object_mut()
                    .unwrap()
                    .remove("elapsedMs")
                    .is_some()
            );
            cases.push((req, answer.json));
        }
    }
    assert!(cases.len() >= 10);
    for (req, expected) in cases.iter().chain(cases.iter().rev()) {
        let mut reply = post(&warm, "/api/v1/query", req).await;
        assert_eq!(reply.status, StatusCode::OK);
        assert!(
            reply
                .json
                .as_object_mut()
                .unwrap()
                .remove("elapsedMs")
                .is_some()
        );
        assert_eq!(reply.json, *expected);
    }
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn repeated_pages_preserve_exact_keys_and_reject_wrong_owners() {
    let Some(db) = setup().await else { return };
    let (_, reference) = db.service(
        Settings {
            cache_bytes: 0,
            ..Settings::default()
        },
        HttpSettings::default(),
    );
    let budget = 8 << 20;
    let (service, router) = db.service(
        Settings {
            cache_bytes: budget,
            ..Settings::default()
        },
        HttpSettings::default(),
    );
    let release = release::read_manifest(&fixture_dir())
        .unwrap()
        .datasets
        .into_iter()
        .find(|r| r.id == "geneva")
        .unwrap()
        .release;
    let base = json!({"dataset":"geneva","release":release,"q":"","area":null,
        "viewport":WORLD,"zoom":10.25,"offset":0,"limit":5,"includeMarkers":true});
    for (field, value) in [
        ("q", json!("")),
        ("q", json!("tilia")),
        ("q", json!("TÍLIA")),
        ("q", json!("unfindablefragment")),
        ("area", json!([6.0, 46.2, 6.2, 46.3])),
        ("viewport", json!(null)),
        ("viewport", json!([6.0, 46.2, 6.2, 46.3])),
        ("zoom", json!(18.25)),
        ("offset", json!(5)),
        ("limit", json!(3)),
        ("includeMarkers", json!(false)),
        ("dataset", json!("porto")),
        ("release", json!("geneva-0000000000000000")),
        ("offset", json!(-1)),
    ] {
        let mut req = base.clone();
        req[field] = value;
        let expected = post(&reference, "/api/v1/query", &req).await;
        for _ in 0..3 {
            let actual = post(&router, "/api/v1/query", &req).await;
            assert_eq!(actual.status, expected.status, "{req}");
            if field == "dataset" || field == "release" {
                assert_eq!(actual.status, StatusCode::NOT_FOUND);
            }
            if actual.status.is_success() {
                assert!(actual.json["elapsedMs"].is_number());
            }
            let stable = |mut v: Value| {
                v.as_object_mut().unwrap().remove("elapsedMs");
                v
            };
            assert_eq!(stable(actual.json), stable(expected.json.clone()), "{req}");
        }
    }
    let stats = service.stats_snapshot();
    assert!(stats["pageBytes"].as_u64().unwrap() <= budget / 8);
    assert!(stats["cacheBytes"].as_u64().unwrap() <= budget);
    db.drop_database().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn sql_labels_and_in_memory_labels_are_identical_for_later_pages() {
    let Some(db) = setup().await else { return };
    let (service, router) = db.service(Settings::default(), HttpSettings::default());
    let release = release::read_manifest(&fixture_dir())
        .unwrap()
        .datasets
        .into_iter()
        .find(|r| r.id == "geneva")
        .unwrap()
        .release;
    let req = json!({"dataset":"geneva","release":release,"q":"","area":null,
        "viewport":WORLD,"zoom":12,"offset":4,"limit":2,"includeMarkers":false});
    let mut previous = None;
    for _ in 0..6 {
        let reply = post(&router, "/api/v1/query", &req).await;
        assert_eq!(reply.status, StatusCode::OK);
        let items = reply.json["items"].clone();
        assert_eq!(items.as_array().unwrap().len(), 2);
        if let Some(value) = previous {
            assert_eq!(items, value);
        }
        previous = Some(items);
    }
    assert_eq!(service.stats_snapshot()["geometryLoads"], 1);
    db.drop_database().await;
}
