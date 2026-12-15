use crate::grid::GridParams;
use crate::normalize::{FIELD_SEP, like_pattern, normalize_text};
use crate::types::{
    Bounds, ClusterMembersRequest, ClusterMembersResponse, DetailRequest, DetailResponse, Marker,
    QueryRequest, QueryResponse, SuggestRequest, SuggestResponse,
};
use anyhow::{Context, Result};
use deadpool_postgres::{Manager, ManagerConfig, Pool, RecyclingMethod, Runtime};
use moka::future::Cache;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;
use tokio_postgres::NoTls;

#[derive(Debug, Clone)]
pub struct ReleaseMeta {
    pub dataset: String,
    pub release: String,
    pub expected_count: i64,
    pub expected_located_count: i64,
    pub dataset_meta: Value,
}

#[derive(Debug, Clone)]
struct CachedSummary {
    total: i64,
    located_total: i64,
    viewport_located_total: i64,
    markers: Vec<Marker>,
    map_aggregated: bool,
}

#[derive(Debug, Default)]
pub struct DbStats {
    pub summary_cache_hits: AtomicU64,
    pub summary_cache_misses: AtomicU64,
    pub page_sql_calls: AtomicU64,
    pub page_sql_skipped: AtomicU64,
    pub suggest_calls: AtomicU64,
    pub detail_calls: AtomicU64,
}

#[derive(Clone)]
pub struct AtlasDb {
    pool: Pool,
    releases: Cache<(String, String), ReleaseMeta>,
    summaries: Cache<String, CachedSummary>,
    pub stats: Arc<DbStats>,
}

#[derive(Debug)]
pub enum ApiError {
    BadRequest(String),
    NotFound(String),
    Internal(anyhow::Error),
}

impl From<anyhow::Error> for ApiError {
    fn from(value: anyhow::Error) -> Self {
        Self::Internal(value)
    }
}

impl AtlasDb {
    pub fn connect_config(
        pg_config: tokio_postgres::Config,
        max_size: usize,
        summary_cache_cap: u64,
    ) -> Result<Self> {
        let mgr_config = ManagerConfig {
            recycling_method: RecyclingMethod::Fast,
        };
        let mgr = Manager::from_config(pg_config, NoTls, mgr_config);
        let pool = Pool::builder(mgr)
            .max_size(max_size)
            .runtime(Runtime::Tokio1)
            .build()
            .context("failed to build postgres pool")?;

        Ok(Self {
            pool,
            releases: Cache::builder().max_capacity(512).build(),
            summaries: Cache::builder().max_capacity(summary_cache_cap).build(),
            stats: Arc::new(DbStats::default()),
        })
    }

    pub fn connect(database_url: &str, max_size: usize, summary_cache_cap: u64) -> Result<Self> {
        let pg_config: tokio_postgres::Config =
            database_url.parse().context("invalid DATABASE_URL")?;
        Self::connect_config(pg_config, max_size, summary_cache_cap)
    }

    pub async fn health(&self) -> Result<(String, i64)> {
        let client = self.pool.get().await.context("pool get")?;
        let row = client
            .query_one(
                "SELECT current_setting('server_version'), (SELECT count(*) FROM atlas.active_releases)",
                &[],
            )
            .await
            .context("health query")?;
        Ok((row.get(0), row.get(1)))
    }

    pub async fn active_manifest(&self) -> Result<Value> {
        let client = self.pool.get().await.context("pool get")?;
        let meta_row = client
            .query_opt(
                "SELECT published_at, provenance FROM atlas.catalogue_meta WHERE id = 1",
                &[],
            )
            .await
            .context("catalogue_meta query")?;
        let rows = client
            .query(
                "SELECT dataset_meta FROM atlas.active_releases ORDER BY dataset",
                &[],
            )
            .await
            .context("active_manifest query")?;
        let datasets: Vec<Value> = rows.into_iter().map(|r| r.get(0)).collect();
        let (published_at, provenance) = match meta_row {
            Some(row) => (row.get::<_, String>(0), row.get::<_, String>(1)),
            None => (
                "1970-01-01T00:00:00.000Z".to_owned(),
                format!("provenance/{}.json", "0".repeat(64)),
            ),
        };
        Ok(json!({
            "version": 1,
            "publishedAt": published_at,
            "provenance": provenance,
            "datasets": datasets,
        }))
    }

    pub async fn require_release(
        &self,
        dataset: &str,
        release: &str,
    ) -> std::result::Result<ReleaseMeta, ApiError> {
        let key = (dataset.to_owned(), release.to_owned());
        if let Some(meta) = self.releases.get(&key).await {
            return Ok(meta);
        }
        let client = self.pool.get().await.context("pool get")?;
        let row = client
            .query_opt(
                "SELECT expected_count, expected_located_count, dataset_meta
                 FROM atlas.validated_releases
                 WHERE dataset = $1 AND release = $2",
                &[&dataset, &release],
            )
            .await
            .context("release lookup")?;

        let Some(row) = row else {
            return Err(ApiError::NotFound(format!(
                "Release {dataset}/{release} is unavailable"
            )));
        };

        let meta = ReleaseMeta {
            dataset: dataset.to_owned(),
            release: release.to_owned(),
            expected_count: row.get(0),
            expected_located_count: row.get(1),
            dataset_meta: row.get(2),
        };
        self.releases.insert(key, meta.clone()).await;
        Ok(meta)
    }

    pub async fn query(&self, req: &QueryRequest) -> std::result::Result<QueryResponse, ApiError> {
        let started = Instant::now();
        let meta = self.require_release(&req.dataset, &req.release).await?;
        let term = normalize_text(&req.q);

        if term.contains('\0') {
            return Ok(QueryResponse {
                dataset: req.dataset.clone(),
                release: req.release.clone(),
                total: 0,
                located_total: 0,
                viewport_located_total: 0,
                items: Vec::new(),
                markers: Vec::new(),
                map_aggregated: false,
                spatial_ready: true,
                elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            });
        }

        let summary_key = summary_cache_key(
            &req.dataset,
            &req.release,
            &term,
            req.area,
            req.viewport,
            req.zoom,
        );

        let summary = if let Some(hit) = self.summaries.get(&summary_key).await {
            self.stats
                .summary_cache_hits
                .fetch_add(1, Ordering::Relaxed);
            hit
        } else {
            self.stats
                .summary_cache_misses
                .fetch_add(1, Ordering::Relaxed);
            let db = self.clone();
            let meta_clone = meta.clone();
            let term_clone = term.clone();
            let area = req.area;
            let viewport = req.viewport;
            let zoom = req.zoom;
            self.summaries
                .try_get_with(summary_key, async move {
                    db.compute_summary(&meta_clone, &term_clone, area, viewport, zoom)
                        .await
                })
                .await
                .map_err(|e| ApiError::Internal(anyhow::anyhow!("{e}")))?
        };

        let items = if req.offset >= summary.total {
            self.stats.page_sql_skipped.fetch_add(1, Ordering::Relaxed);
            Vec::new()
        } else {
            self.stats.page_sql_calls.fetch_add(1, Ordering::Relaxed);
            self.compute_page(&meta, &term, req.area, req.offset, req.limit)
                .await?
        };

        Ok(QueryResponse {
            dataset: req.dataset.clone(),
            release: req.release.clone(),
            total: summary.total,
            located_total: summary.located_total,
            viewport_located_total: summary.viewport_located_total,
            items,
            markers: summary.markers,
            map_aggregated: summary.map_aggregated,
            spatial_ready: true,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        })
    }

    async fn compute_summary(
        &self,
        meta: &ReleaseMeta,
        term: &str,
        area: Option<Bounds>,
        viewport: Bounds,
        zoom: f64,
    ) -> Result<CachedSummary> {
        let client = self.pool.get().await.context("pool get")?;
        let grid = GridParams::from_viewport(viewport, zoom);
        let global_empty = term.is_empty() && area.is_none();

        let rows = if global_empty {
            // Fast path: index-only spatial scan on located rows inside viewport.
            client
                .query(
                    "WITH grouped AS (
                       SELECT
                         CASE WHEN $7 <= 1 OR lon <= $3 THEN 0
                              WHEN lon >= $4 THEN $7 - 1
                              WHEN (lon - $3) * $7 < ($4 - $3) THEN 0
                              ELSE least($7 - 1, floor(((lon - $3) / ($4 - $3)) * $7)::int) END AS gx,
                         CASE WHEN $8 <= 1 OR lat <= $5 THEN 0
                              WHEN lat >= $6 THEN $8 - 1
                              WHEN (lat - $5) * $8 < ($6 - $5) THEN 0
                              ELSE least($8 - 1, floor(((lat - $5) / ($6 - $5)) * $8)::int) END AS gy,
                         count(*)::bigint AS members,
                         avg(lon) AS mean_lon,
                         avg(lat) AS mean_lat,
                         min(ordinal)::bigint AS first_ordinal
                       FROM atlas.records
                       WHERE dataset = $1 AND release = $2
                         AND lon IS NOT NULL
                         AND lon >= $3 AND lon <= $4
                         AND lat >= $5 AND lat <= $6
                       GROUP BY 1, 2
                     )
                     SELECT g.gx, g.gy, g.members, g.members AS located_members,
                            g.mean_lon, g.mean_lat,
                            CASE WHEN g.members = 1 THEN (
                              SELECT r.summary FROM atlas.records r
                              WHERE r.dataset = $1 AND r.release = $2 AND r.ordinal = g.first_ordinal
                            ) ELSE NULL END AS tree_summary
                     FROM grouped g
                     ORDER BY g.gx, g.gy",
                    &[
                        &meta.dataset,
                        &meta.release,
                        &grid.w,
                        &grid.e,
                        &grid.s,
                        &grid.n,
                        &grid.cols,
                        &grid.rows,
                    ],
                )
                .await
                .context("summary global_empty query")?
        } else {
            let pattern = like_pattern(term);
            let use_trgm =
                !term.is_empty() && term.chars().count() >= 3 && !term.contains(FIELD_SEP);
            let has_area = area.is_some();
            let [aw, as_, ae, an] = area.unwrap_or([-180.0, -90.0, 180.0, 90.0]);
            let has_term = !term.is_empty();

            let sql = if use_trgm {
                // Uses idx_records_search_trgm (GIN) + exact field-by-field recheck.
                "WITH grouped AS (
                   SELECT
                     CASE WHEN lon IS NOT NULL AND lon >= $3 AND lon <= $4 AND lat >= $5 AND lat <= $6 THEN
                       CASE WHEN $7 <= 1 OR lon <= $3 THEN 0
                            WHEN lon >= $4 THEN $7 - 1
                            WHEN (lon - $3) * $7 < ($4 - $3) THEN 0
                            ELSE least($7 - 1, floor(((lon - $3) / ($4 - $3)) * $7)::int) END
                     ELSE -1 END AS gx,
                     CASE WHEN lon IS NOT NULL AND lon >= $3 AND lon <= $4 AND lat >= $5 AND lat <= $6 THEN
                       CASE WHEN $8 <= 1 OR lat <= $5 THEN 0
                            WHEN lat >= $6 THEN $8 - 1
                            WHEN (lat - $5) * $8 < ($6 - $5) THEN 0
                            ELSE least($8 - 1, floor(((lat - $5) / ($6 - $5)) * $8)::int) END
                     ELSE -1 END AS gy,
                     count(*)::bigint AS members,
                     count(lon)::bigint AS located_members,
                     avg(lon) AS mean_lon,
                     avg(lat) AS mean_lat,
                     min(ordinal)::bigint AS first_ordinal
                   FROM atlas.records
                   WHERE dataset = $1 AND release = $2
                     AND search_text LIKE $9 ESCAPE E'\\\\'
                     AND (search_id LIKE $9 ESCAPE E'\\\\'
                       OR search_tag LIKE $9 ESCAPE E'\\\\'
                       OR search_scientific LIKE $9 ESCAPE E'\\\\'
                       OR search_common LIKE $9 ESCAPE E'\\\\'
                       OR search_location LIKE $9 ESCAPE E'\\\\')
                     AND (NOT $10 OR (lon IS NOT NULL AND lon >= $11 AND lon <= $12 AND lat >= $13 AND lat <= $14))
                   GROUP BY 1, 2
                 )
                 SELECT g.gx, g.gy, g.members, g.located_members,
                        g.mean_lon, g.mean_lat,
                        CASE WHEN g.gx >= 0 AND g.members = 1 THEN (
                          SELECT r.summary FROM atlas.records r
                          WHERE r.dataset = $1 AND r.release = $2 AND r.ordinal = g.first_ordinal
                        ) ELSE NULL END AS tree_summary
                 FROM grouped g
                 ORDER BY g.gx, g.gy"
            } else {
                // Uses idx_records_search_cover (index-only scan, zero heap fetches).
                "WITH grouped AS (
                   SELECT
                     CASE WHEN lon IS NOT NULL AND lon >= $3 AND lon <= $4 AND lat >= $5 AND lat <= $6 THEN
                       CASE WHEN $7 <= 1 OR lon <= $3 THEN 0
                            WHEN lon >= $4 THEN $7 - 1
                            WHEN (lon - $3) * $7 < ($4 - $3) THEN 0
                            ELSE least($7 - 1, floor(((lon - $3) / ($4 - $3)) * $7)::int) END
                     ELSE -1 END AS gx,
                     CASE WHEN lon IS NOT NULL AND lon >= $3 AND lon <= $4 AND lat >= $5 AND lat <= $6 THEN
                       CASE WHEN $8 <= 1 OR lat <= $5 THEN 0
                            WHEN lat >= $6 THEN $8 - 1
                            WHEN (lat - $5) * $8 < ($6 - $5) THEN 0
                            ELSE least($8 - 1, floor(((lat - $5) / ($6 - $5)) * $8)::int) END
                     ELSE -1 END AS gy,
                     count(*)::bigint AS members,
                     count(lon)::bigint AS located_members,
                     avg(lon) AS mean_lon,
                     avg(lat) AS mean_lat,
                     min(ordinal)::bigint AS first_ordinal
                   FROM atlas.records
                   WHERE dataset = $1 AND release = $2
                     AND (NOT $15 OR (search_id LIKE $9 ESCAPE E'\\\\'
                       OR search_tag LIKE $9 ESCAPE E'\\\\'
                       OR search_scientific LIKE $9 ESCAPE E'\\\\'
                       OR search_common LIKE $9 ESCAPE E'\\\\'
                       OR search_location LIKE $9 ESCAPE E'\\\\'))
                     AND (NOT $10 OR (lon IS NOT NULL AND lon >= $11 AND lon <= $12 AND lat >= $13 AND lat <= $14))
                   GROUP BY 1, 2
                 )
                 SELECT g.gx, g.gy, g.members, g.located_members,
                        g.mean_lon, g.mean_lat,
                        CASE WHEN g.gx >= 0 AND g.members = 1 THEN (
                          SELECT r.summary FROM atlas.records r
                          WHERE r.dataset = $1 AND r.release = $2 AND r.ordinal = g.first_ordinal
                        ) ELSE NULL END AS tree_summary
                 FROM grouped g
                 ORDER BY g.gx, g.gy"
            };

            if use_trgm {
                client
                    .query(
                        sql,
                        &[
                            &meta.dataset,
                            &meta.release,
                            &grid.w,
                            &grid.e,
                            &grid.s,
                            &grid.n,
                            &grid.cols,
                            &grid.rows,
                            &pattern,
                            &has_area,
                            &aw,
                            &ae,
                            &as_,
                            &an,
                        ],
                    )
                    .await
                    .context("summary trgm query")?
            } else {
                client
                    .query(
                        sql,
                        &[
                            &meta.dataset,
                            &meta.release,
                            &grid.w,
                            &grid.e,
                            &grid.s,
                            &grid.n,
                            &grid.cols,
                            &grid.rows,
                            &pattern,
                            &has_area,
                            &aw,
                            &ae,
                            &as_,
                            &an,
                            &has_term,
                        ],
                    )
                    .await
                    .context("summary cover query")?
            }
        };

        let mut scanned_total: i64 = 0;
        let mut scanned_located: i64 = 0;
        let mut viewport_located: i64 = 0;
        let mut map_aggregated = false;
        let mut markers = Vec::with_capacity(rows.len());

        for row in rows {
            let gx: i32 = row.get(0);
            let gy: i32 = row.get(1);
            let members: i64 = row.get(2);
            let located_members: i64 = row.get(3);
            scanned_total += members;
            scanned_located += located_members;

            if gx < 0 {
                continue;
            }
            viewport_located += members;
            if members == 1 {
                let tree: Option<Value> = row.get(6);
                if let Some(tree) = tree {
                    markers.push(Marker::Tree { tree });
                }
            } else {
                map_aggregated = true;
                let mean_lon: f64 = row.get(4);
                let mean_lat: f64 = row.get(5);
                let position = grid.badge_of(mean_lon, mean_lat, gx, gy);
                let id = gy * 32 + gx + 1;
                markers.push(Marker::Cluster {
                    id,
                    cell: format!("{gx}:{gy}"),
                    position,
                    count: members,
                    zoom: grid.next_zoom,
                });
            }
        }

        let (total, located_total) = if global_empty {
            (meta.expected_count, meta.expected_located_count)
        } else {
            (scanned_total, scanned_located)
        };

        Ok(CachedSummary {
            total,
            located_total,
            viewport_located_total: viewport_located,
            markers,
            map_aggregated,
        })
    }

    async fn compute_page(
        &self,
        meta: &ReleaseMeta,
        term: &str,
        area: Option<Bounds>,
        offset: i64,
        limit: i64,
    ) -> Result<Vec<Value>> {
        let client = self.pool.get().await.context("pool get")?;
        let rows = if term.is_empty() && area.is_none() {
            let end = offset.saturating_add(limit);
            client
                .query(
                    "SELECT summary FROM atlas.records
                     WHERE dataset = $1 AND release = $2
                       AND ordinal >= $3 AND ordinal < $4
                     ORDER BY ordinal",
                    &[&meta.dataset, &meta.release, &offset, &end],
                )
                .await
                .context("page ordinal range query")?
        } else {
            let pattern = like_pattern(term);
            let use_trgm =
                !term.is_empty() && term.chars().count() >= 3 && !term.contains(FIELD_SEP);
            let has_area = area.is_some();
            let [aw, as_, ae, an] = area.unwrap_or([-180.0, -90.0, 180.0, 90.0]);
            let has_term = !term.is_empty();

            if use_trgm {
                client
                    .query(
                        "WITH selected AS MATERIALIZED (
                           SELECT ordinal FROM atlas.records
                           WHERE dataset = $1 AND release = $2
                             AND search_text LIKE $3 ESCAPE E'\\\\'
                             AND (search_id LIKE $3 ESCAPE E'\\\\'
                               OR search_tag LIKE $3 ESCAPE E'\\\\'
                               OR search_scientific LIKE $3 ESCAPE E'\\\\'
                               OR search_common LIKE $3 ESCAPE E'\\\\'
                               OR search_location LIKE $3 ESCAPE E'\\\\')
                             AND (NOT $4 OR (lon IS NOT NULL AND lon >= $5 AND lon <= $6 AND lat >= $7 AND lat <= $8))
                           ORDER BY ordinal
                           OFFSET $9 LIMIT $10
                         )
                         SELECT r.summary
                         FROM selected s
                         JOIN atlas.records r
                           ON r.dataset = $1 AND r.release = $2 AND r.ordinal = s.ordinal
                         ORDER BY s.ordinal",
                        &[
                            &meta.dataset,
                            &meta.release,
                            &pattern,
                            &has_area,
                            &aw,
                            &ae,
                            &as_,
                            &an,
                            &offset,
                            &limit,
                        ],
                    )
                    .await
                    .context("page trgm query")?
            } else {
                client
                    .query(
                        "WITH selected AS MATERIALIZED (
                           SELECT ordinal FROM atlas.records
                           WHERE dataset = $1 AND release = $2
                             AND (NOT $11 OR (search_id LIKE $3 ESCAPE E'\\\\'
                               OR search_tag LIKE $3 ESCAPE E'\\\\'
                               OR search_scientific LIKE $3 ESCAPE E'\\\\'
                               OR search_common LIKE $3 ESCAPE E'\\\\'
                               OR search_location LIKE $3 ESCAPE E'\\\\'))
                             AND (NOT $4 OR (lon IS NOT NULL AND lon >= $5 AND lon <= $6 AND lat >= $7 AND lat <= $8))
                           ORDER BY ordinal
                           OFFSET $9 LIMIT $10
                         )
                         SELECT r.summary
                         FROM selected s
                         JOIN atlas.records r
                           ON r.dataset = $1 AND r.release = $2 AND r.ordinal = s.ordinal
                         ORDER BY s.ordinal",
                        &[
                            &meta.dataset,
                            &meta.release,
                            &pattern,
                            &has_area,
                            &aw,
                            &ae,
                            &as_,
                            &an,
                            &offset,
                            &limit,
                            &has_term,
                        ],
                    )
                    .await
                    .context("page cover query")?
            }
        };

        Ok(rows.into_iter().map(|r| r.get(0)).collect())
    }

    pub async fn cluster_members(
        &self,
        req: &ClusterMembersRequest,
    ) -> std::result::Result<ClusterMembersResponse, ApiError> {
        let started = Instant::now();
        let meta = self.require_release(&req.dataset, &req.release).await?;
        let grid = GridParams::from_viewport(req.viewport, req.zoom);
        let (cell_x, cell_y) = parse_cell(&req.cell, grid.cols, grid.rows)
            .ok_or_else(|| ApiError::BadRequest("Invalid cluster cell".into()))?;
        let term = normalize_text(&req.q);
        if term.contains('\0') {
            return Ok(ClusterMembersResponse {
                total: 0,
                items: Vec::new(),
                elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            });
        }

        let client = self.pool.get().await.context("pool get")?;
        let pattern = like_pattern(&term);
        let has_term = !term.is_empty();
        let has_area = req.area.is_some();
        let [aw, as_, ae, an] = req.area.unwrap_or([-180.0, -90.0, 180.0, 90.0]);

        let total_row = client
            .query_one(
                "SELECT count(*)::bigint FROM atlas.records
                 WHERE dataset = $1 AND release = $2
                   AND lon IS NOT NULL AND lon >= $3 AND lon <= $4 AND lat >= $5 AND lat <= $6
                   AND (CASE WHEN $7 <= 1 OR lon <= $3 THEN 0
                             WHEN lon >= $4 THEN $7 - 1
                             WHEN (lon - $3) * $7 < ($4 - $3) THEN 0
                             ELSE least($7 - 1, floor(((lon - $3) / ($4 - $3)) * $7)::int) END) = $9
                   AND (CASE WHEN $8 <= 1 OR lat <= $5 THEN 0
                             WHEN lat >= $6 THEN $8 - 1
                             WHEN (lat - $5) * $8 < ($6 - $5) THEN 0
                             ELSE least($8 - 1, floor(((lat - $5) / ($6 - $5)) * $8)::int) END) = $10
                   AND (NOT $11 OR (search_id LIKE $12 ESCAPE E'\\\\'
                     OR search_tag LIKE $12 ESCAPE E'\\\\'
                     OR search_scientific LIKE $12 ESCAPE E'\\\\'
                     OR search_common LIKE $12 ESCAPE E'\\\\'
                     OR search_location LIKE $12 ESCAPE E'\\\\'))
                   AND (NOT $13 OR (lon >= $14 AND lon <= $15 AND lat >= $16 AND lat <= $17))",
                &[
                    &meta.dataset,
                    &meta.release,
                    &grid.w,
                    &grid.e,
                    &grid.s,
                    &grid.n,
                    &grid.cols,
                    &grid.rows,
                    &cell_x,
                    &cell_y,
                    &has_term,
                    &pattern,
                    &has_area,
                    &aw,
                    &ae,
                    &as_,
                    &an,
                ],
            )
            .await
            .context("cluster_members count")?;
        let total: i64 = total_row.get(0);

        let items = if req.offset >= total {
            Vec::new()
        } else {
            let rows = client
                .query(
                    "WITH selected AS MATERIALIZED (
                       SELECT ordinal FROM atlas.records
                       WHERE dataset = $1 AND release = $2
                         AND lon IS NOT NULL AND lon >= $3 AND lon <= $4 AND lat >= $5 AND lat <= $6
                         AND (CASE WHEN $7 <= 1 OR lon <= $3 THEN 0
                                   WHEN lon >= $4 THEN $7 - 1
                                   WHEN (lon - $3) * $7 < ($4 - $3) THEN 0
                                   ELSE least($7 - 1, floor(((lon - $3) / ($4 - $3)) * $7)::int) END) = $9
                         AND (CASE WHEN $8 <= 1 OR lat <= $5 THEN 0
                                   WHEN lat >= $6 THEN $8 - 1
                                   WHEN (lat - $5) * $8 < ($6 - $5) THEN 0
                                   ELSE least($8 - 1, floor(((lat - $5) / ($6 - $5)) * $8)::int) END) = $10
                         AND (NOT $11 OR (search_id LIKE $12 ESCAPE E'\\\\'
                           OR search_tag LIKE $12 ESCAPE E'\\\\'
                           OR search_scientific LIKE $12 ESCAPE E'\\\\'
                           OR search_common LIKE $12 ESCAPE E'\\\\'
                           OR search_location LIKE $12 ESCAPE E'\\\\'))
                         AND (NOT $13 OR (lon >= $14 AND lon <= $15 AND lat >= $16 AND lat <= $17))
                       ORDER BY ordinal
                       OFFSET $18 LIMIT $19
                     )
                     SELECT r.summary FROM selected s
                     JOIN atlas.records r
                       ON r.dataset = $1 AND r.release = $2 AND r.ordinal = s.ordinal
                     ORDER BY s.ordinal",
                    &[
                        &meta.dataset,
                        &meta.release,
                        &grid.w,
                        &grid.e,
                        &grid.s,
                        &grid.n,
                        &grid.cols,
                        &grid.rows,
                        &cell_x,
                        &cell_y,
                        &has_term,
                        &pattern,
                        &has_area,
                        &aw,
                        &ae,
                        &as_,
                        &an,
                        &req.offset,
                        &req.limit,
                    ],
                )
                .await
                .context("cluster_members page")?;
            rows.into_iter().map(|r| r.get(0)).collect()
        };

        Ok(ClusterMembersResponse {
            total,
            items,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        })
    }

    pub async fn suggest(
        &self,
        req: &SuggestRequest,
    ) -> std::result::Result<SuggestResponse, ApiError> {
        let started = Instant::now();
        self.stats.suggest_calls.fetch_add(1, Ordering::Relaxed);
        let meta = self.require_release(&req.dataset, &req.release).await?;
        let term = normalize_text(&req.q);
        let utf16_len: usize = term.encode_utf16().count();
        if term.contains('\0') || utf16_len < 2 {
            return Ok(SuggestResponse {
                values: Vec::new(),
                elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            });
        }
        let pattern = like_pattern(&term);
        let client = self.pool.get().await.context("pool get")?;
        let rows = client
            .query(
                "SELECT value FROM atlas.dictionary
                 WHERE dataset = $1 AND release = $2
                   AND normalized LIKE $3 ESCAPE E'\\\\'
                 ORDER BY ordinal
                 LIMIT 8",
                &[&meta.dataset, &meta.release, &pattern],
            )
            .await
            .context("suggest query")?;
        Ok(SuggestResponse {
            values: rows.into_iter().map(|r| r.get(0)).collect(),
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        })
    }

    pub async fn detail(
        &self,
        req: &DetailRequest,
    ) -> std::result::Result<DetailResponse, ApiError> {
        let started = Instant::now();
        self.stats.detail_calls.fetch_add(1, Ordering::Relaxed);
        let meta = self.require_release(&req.dataset, &req.release).await?;
        if req.source_id.contains('\0') {
            return Ok(DetailResponse {
                tree: None,
                elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            });
        }
        let client = self.pool.get().await.context("pool get")?;
        let row = client
            .query_opt(
                "SELECT canonical FROM atlas.records
                 WHERE dataset = $1 AND release = $2 AND source_id = $3",
                &[&meta.dataset, &meta.release, &req.source_id],
            )
            .await
            .context("detail query")?;
        Ok(DetailResponse {
            tree: row.map(|r| r.get(0)),
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        })
    }

    pub fn stats_snapshot(&self) -> Value {
        let status = self.pool.status();
        json!({
            "poolSize": status.size,
            "poolAvailable": status.available,
            "poolMax": status.max_size,
            "summaryCacheEntries": self.summaries.entry_count(),
            "releaseCacheEntries": self.releases.entry_count(),
            "summaryCacheHits": self.stats.summary_cache_hits.load(Ordering::Relaxed),
            "summaryCacheMisses": self.stats.summary_cache_misses.load(Ordering::Relaxed),
            "pageSqlCalls": self.stats.page_sql_calls.load(Ordering::Relaxed),
            "pageSqlSkipped": self.stats.page_sql_skipped.load(Ordering::Relaxed),
            "suggestCalls": self.stats.suggest_calls.load(Ordering::Relaxed),
            "detailCalls": self.stats.detail_calls.load(Ordering::Relaxed),
        })
    }
}

fn parse_cell(cell: &str, cols: i32, rows: i32) -> Option<(i32, i32)> {
    let (xs, ys) = cell.split_once(':')?;
    let x: i32 = xs.parse().ok()?;
    let y: i32 = ys.parse().ok()?;
    if x >= 0 && x < cols && y >= 0 && y < rows {
        Some((x, y))
    } else {
        None
    }
}

fn summary_cache_key(
    dataset: &str,
    release: &str,
    term: &str,
    area: Option<Bounds>,
    viewport: Bounds,
    zoom: f64,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(dataset.as_bytes());
    hasher.update([0]);
    hasher.update(release.as_bytes());
    hasher.update([0]);
    hasher.update(term.as_bytes());
    hasher.update([0]);
    if let Some(a) = area {
        hasher.update([1]);
        for v in a {
            hasher.update(v.to_bits().to_le_bytes());
        }
    } else {
        hasher.update([0]);
    }
    for v in viewport {
        hasher.update(v.to_bits().to_le_bytes());
    }
    hasher.update(zoom.to_bits().to_le_bytes());
    hex::encode(hasher.finalize())
}
