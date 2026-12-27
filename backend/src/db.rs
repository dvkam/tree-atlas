//! Query service: PostgreSQL access with overload protection, plus the in-memory structures that
//! make repeated map requests cheap.
//!
//! Every search runs in two steps:
//! 1. The *selection* (which records match a term and an optional area) is computed once per
//!    `(release, term, area)` and cached as a sorted list of ordinals. Dictionary matching happens
//!    in memory; PostgreSQL finds the records through the per-release partition.
//! 2. Totals, the result page and the viewport's markers are derived from the selection and the
//!    release's exact coordinates. A pan reuses the selection while it is resident and resolves
//!    just the page and its singleton labels when the full search index is absent.
//!
//! Overload protection: every statement has a server-side `statement_timeout` and is cancelled
//! when its HTTP request is dropped; waiting for a pooled connection is bounded; expensive work
//! (searches and geometry loads) is limited to `search_concurrency` at a time with a bounded
//! queue. Requests that cannot be served in time get 503 with `Retry-After`.

use crate::dictionary::Dictionary;
use crate::grid::GridParams;
use crate::normalize::{like_pattern, normalize_text};
use crate::types::{
    Bounds, ClusterMembersRequest, ClusterMembersResponse, DetailResponse, Marker, QueryRequest,
    QueryResponse, SuggestResponse, Summary, UNMATCHABLE,
};
use deadpool_postgres::{
    Manager, ManagerConfig, Object, Pool, PoolError, RecyclingMethod, Runtime,
};
use futures_util::TryStreamExt;
use moka::future::Cache;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;
use tokio_postgres::error::SqlState;
use tokio_postgres::types::{ToSql, Type};
use tokio_postgres::{NoTls, Row};

#[derive(Debug, Clone)]
pub struct Settings {
    pub pool_max: usize,
    pub pool_wait: Duration,
    pub statement_timeout: Duration,
    pub search_concurrency: usize,
    pub search_queue_wait: Duration,
    pub cache_bytes: u64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            pool_max: 16,
            pool_wait: Duration::from_millis(1000),
            statement_timeout: Duration::from_millis(5000),
            search_concurrency: 4,
            search_queue_wait: Duration::from_millis(2000),
            cache_bytes: 512 * 1024 * 1024,
        }
    }
}

/// Errors carry a stable machine-readable code; the API turns them into JSON bodies.
#[derive(Debug, Clone)]
pub enum ApiError {
    BadRequest(&'static str, String),
    NotFound(&'static str, String),
    /// Temporarily unable to serve: 503 with `Retry-After`.
    Overloaded(&'static str, String),
    /// The database failed; details are logged, not returned.
    Unavailable(String),
}

impl ApiError {
    fn database(error: &tokio_postgres::Error) -> Self {
        match error.code() {
            Some(code) if *code == SqlState::QUERY_CANCELED => Self::Overloaded(
                "query_timeout",
                "The search took too long. Try again or narrow it.".into(),
            ),
            _ => Self::Unavailable(format!("{error:#}")),
        }
    }
}

impl From<tokio_postgres::Error> for ApiError {
    fn from(error: tokio_postgres::Error) -> Self {
        Self::database(&error)
    }
}

impl From<PoolError> for ApiError {
    fn from(error: PoolError) -> Self {
        match error {
            PoolError::Timeout(_) => Self::Overloaded(
                "overloaded",
                "All database connections are busy. Try again shortly.".into(),
            ),
            PoolError::Backend(error) => Self::database(&error),
            other => Self::Unavailable(other.to_string()),
        }
    }
}

/// Lightweight metadata for an immutable release. Browsing does not require the search index.
#[derive(Debug)]
pub struct ReleaseData {
    pub key: i32,
    pub dataset: String,
    pub release: String,
    pub expected_count: i64,
    pub expected_located: i64,
    pub dataset_meta: Value,
    word_count: usize,
    deep_pages: AtomicU64,
    id_alphabet: Vec<char>,
    id_max_chars: usize,
}

#[derive(Debug)]
struct SearchIndex {
    values: Vec<String>,
    normalized: Dictionary,
    spelling_uses: Vec<u32>,
    fields: Vec<u8>,
    value_records: Vec<u32>,
}

impl SearchIndex {
    fn weight(&self) -> u32 {
        let strings: usize = self.values.iter().map(|s| s.len() + 24).sum();
        u32::try_from(strings + self.normalized.bytes() + 9 * self.values.len() + 4096)
            .unwrap_or(u32::MAX)
    }
}

impl ReleaseData {
    fn weight(&self) -> u32 {
        u32::try_from(
            4096 + self.dataset.capacity()
                + self.release.capacity()
                + 4 * self.id_alphabet.capacity(),
        )
        .unwrap_or(u32::MAX)
    }

    /// Whether `term` can occur in some normalised source ID of this release.
    fn ids_may_contain(&self, term: &str) -> bool {
        term.chars().count() <= self.id_max_chars
            && term
                .chars()
                .all(|c| self.id_alphabet.binary_search(&c).is_ok())
    }
}

// A common fragment in unique survey tags can match almost every dictionary entry.
// Keep small lists indexable. Bound the number of array elements PostgreSQL must plan
// across four ANY clauses, and use one bit per dictionary entry for the broad case.
const MAX_INDEX_PROBES: usize = 8192;

// This pinned release stores "street · community", a street alone or a community alone.
// Every named community has at least one two-field row. Reject street-only queries.
fn community_refs(dictionary: &[String], label: &str) -> Vec<i32> {
    let suffix = format!(" · {label}");
    let mut standalone = None;
    let mut refs = Vec::new();
    for (i, text) in dictionary.iter().enumerate() {
        if text.ends_with(&suffix) {
            refs.push(i as i32);
        } else if text == label {
            standalone = Some(i as i32);
        }
    }
    if !refs.is_empty() {
        refs.extend(standalone);
    }
    refs
}

enum WordMatches {
    Sparse(Vec<i32>),
    Dense(Vec<u8>),
}

fn matching_words(dictionary: &Dictionary, term: &str) -> WordMatches {
    let mut matching = dictionary
        .candidates(term)
        .filter_map(|(i, word)| word.contains(term).then_some(i as i32));
    let head: Vec<_> = matching.by_ref().take(MAX_INDEX_PROBES + 1).collect();
    if head.len() <= MAX_INDEX_PROBES {
        return WordMatches::Sparse(head);
    }
    let mut bits = vec![0u8; dictionary.len().div_ceil(8)];
    for index in head.into_iter().chain(matching) {
        let i = index as usize;
        // PostgreSQL get_bit(bytea, index) starts at the low bit of each byte.
        bits[i / 8] |= 1 << (i % 8);
    }
    WordMatches::Dense(bits)
}

/// Page offsets and limits change the summaries, never these counts. Match the exact
/// camera (including fractional zoom), normalized search and immutable release.
#[derive(Debug, Clone, Hash, PartialEq, Eq)]
struct MapScope {
    release: i32,
    term: String,
    area: Option<[u64; 4]>,
    viewport: [u64; 4],
    zoom: u64,
}

#[derive(Debug, Clone, Default)]
struct MapCounts {
    located_total: i64,
    viewport_total: i64,
    map_aggregated: bool,
}

/// A query can revisit a small result long after a large dictionary has been evicted.
/// The validated owner AND release form the immutable namespace. Keep the viewport
/// and pagination exact, including the distinction between absent and empty markers.
#[derive(Debug, Clone, Hash, PartialEq, Eq)]
struct PageKey {
    dataset: String,
    release: String,
    term: String,
    area: Option<[u64; 4]>,
    viewport: Option<[u64; 4]>,
    zoom: u64,
    offset: i64,
    limit: i64,
    markers: bool,
}

impl From<&QueryRequest> for PageKey {
    fn from(r: &QueryRequest) -> Self {
        Self {
            dataset: r.dataset.clone(),
            release: r.release.clone(),
            term: r.q.clone(),
            area: r.area.map(|b| b.map(f64::to_bits)),
            viewport: r.viewport.map(|b| b.map(f64::to_bits)),
            zoom: r.zoom.to_bits(),
            offset: r.offset,
            limit: r.limit,
            markers: r.include_markers,
        }
    }
}

/// No transport headers, encoded responses, request clocks or errors are retained.
#[derive(Debug, Clone)]
struct Page {
    total: i64,
    counts: MapCounts,
    items: Vec<Summary>,
    markers: Option<Vec<Marker>>,
}

fn page_weight(key: &PageKey, page: &Arc<Page>) -> u32 {
    let owned = 768
        + key.dataset.capacity()
        + key.release.capacity()
        + key.term.capacity()
        + page.items.capacity() * std::mem::size_of::<Summary>()
        + page.items.iter().map(summary_bytes).sum::<usize>();
    let markers = page.markers.as_ref().map_or(0, |v| {
        v.capacity() * std::mem::size_of::<Marker>()
            + v.iter()
                .map(|marker| match marker {
                    Marker::Tree { tree } => summary_bytes(tree),
                    Marker::Cluster { cell, .. } => cell.capacity() + 16,
                })
                .sum::<usize>()
    });
    u32::try_from(owned + markers).unwrap_or(u32::MAX)
}

#[derive(Debug, Clone, Hash, PartialEq, Eq)]
enum CacheKey {
    Release(String),
    Geometry(i32),
    Term(i32, String),
    Area(i32, String, [u64; 4]),
    Map(Box<MapScope>),
    Layout(Box<MapScope>),
    Summaries(i32, Box<[u32]>, Box<[u32]>),
}

#[derive(Debug, Clone)]
enum CacheValue {
    Release(Arc<ReleaseData>),
    Geometry(Arc<Vec<f64>>),
    Ordinals(Arc<Vec<u32>>),
    Map(MapCounts),
    Layout(Arc<MapLayout>),
    Summaries(Arc<SummaryRows>),
}

// Store the ordered projections separately from the map layout. A pan that leaves
// the page and its singletons unchanged needs no new database reads.
type SummaryRows = (Vec<Summary>, Vec<Summary>);

fn summary_bytes(s: &Summary) -> usize {
    let labels = [&s.tag, &s.scientific_name, &s.common_name, &s.location];
    // Include the owned ordinal in the key and allocator overhead for up to six strings.
    std::mem::size_of::<u32>()
        + 96
        + s.dataset.capacity()
        + s.source_id.capacity()
        + labels
            .into_iter()
            .flatten()
            .map(String::capacity)
            .sum::<usize>()
}
#[derive(Debug, Default, Clone)]
struct Cell {
    index: usize,
    first: u32,
    count: i64,
    sum: [f64; 2],
    bounds: [f64; 4],
}

#[derive(Debug)]
struct MapLayout {
    counts: MapCounts,
    cells: Box<[Cell]>,
}

fn weigh(key: &CacheKey, value: &CacheValue) -> u32 {
    match value {
        CacheValue::Release(r) => r.weight(),
        CacheValue::Summaries(rows) => {
            let storage = (rows.0.capacity() + rows.1.capacity()) * std::mem::size_of::<Summary>();
            let owned = rows
                .0
                .iter()
                .chain(&rows.1)
                .map(summary_bytes)
                .sum::<usize>();
            u32::try_from(512 + storage + owned).unwrap_or(u32::MAX)
        }
        CacheValue::Geometry(g) => u32::try_from(g.len() * 8 + 64).unwrap_or(u32::MAX),
        CacheValue::Ordinals(o) => u32::try_from(o.len() * 4 + 64).unwrap_or(u32::MAX),
        CacheValue::Layout(layout) => {
            let CacheKey::Layout(scope) = key else {
                unreachable!("map layout requires a scope")
            };
            u32::try_from(512 + scope.term.capacity() + std::mem::size_of_val(&*layout.cells))
                .unwrap_or(u32::MAX)
        }
        CacheValue::Map(_) => {
            let CacheKey::Map(scope) = key else {
                unreachable!("map counts require a scope")
            };
            // Include the owned key and entry overhead in the existing shared byte budget.
            u32::try_from(512 + scope.term.capacity()).unwrap_or(u32::MAX)
        }
    }
}

/// The records a request covers, in result (index) order.
#[derive(Clone)]
enum Selection {
    All(u32),
    Some(Arc<Vec<u32>>),
}

impl Selection {
    fn len(&self) -> usize {
        match self {
            Selection::All(n) => *n as usize,
            Selection::Some(v) => v.len(),
        }
    }
    fn page(&self, offset: i64, limit: i64) -> Vec<u32> {
        let start = usize::try_from(offset)
            .unwrap_or(usize::MAX)
            .min(self.len());
        let end = start
            .saturating_add(usize::try_from(limit).unwrap_or(0))
            .min(self.len());
        match self {
            Selection::All(_) => (start as u32..end as u32).collect(),
            Selection::Some(v) => v[start..end].to_vec(),
        }
    }
    // With no term or area, compare the camera to eight consecutive pairs
    // without branching on each coordinate. Visit only set lanes, in source
    // order, so floating-point cluster sums and the first ordinal stay exact.
    fn visible(
        &self,
        geometry: &[f64],
        grid: GridParams,
        located: i64,
        mut visit: impl FnMut(u32, f64, f64),
    ) -> i64 {
        match self {
            Selection::All(n) => {
                let (blocks, tail) = geometry.as_chunks::<16>();
                debug_assert_eq!(geometry.len(), *n as usize * 2);
                for (i, pairs) in blocks.iter().enumerate() {
                    let mut lanes = u64::from_le_bytes(std::array::from_fn(|j| {
                        let (x, y) = (pairs[2 * j], pairs[2 * j + 1]);
                        u8::from((x >= grid.w) & (x <= grid.e) & (y >= grid.s) & (y <= grid.n))
                    }));
                    while lanes != 0 {
                        let j = lanes.trailing_zeros() as usize / 8;
                        visit((i * 8 + j) as u32, pairs[2 * j], pairs[2 * j + 1]);
                        lanes &= lanes - 1;
                    }
                }
                for (j, pair) in tail.as_chunks::<2>().0.iter().enumerate() {
                    if grid.inside(pair[0], pair[1]) {
                        visit((blocks.len() * 8 + j) as u32, pair[0], pair[1]);
                    }
                }
                located
            }
            Selection::Some(ordinals) => {
                let mut count = 0;
                for &o in ordinals.iter() {
                    let (x, y) = (geometry[o as usize * 2], geometry[o as usize * 2 + 1]);
                    if !x.is_nan() {
                        count += 1;
                    }
                    if grid.inside(x, y) {
                        visit(o, x, y);
                    }
                }
                count
            }
        }
    }

    /// Compute just the totals for a page requested without a preceding map response.
    fn map_counts(&self, geometry: &[f64], grid: GridParams, located: i64) -> MapCounts {
        let mut seen = vec![false; grid.cols as usize * grid.rows as usize];
        let mut counts = MapCounts::default();
        counts.located_total = self.visible(geometry, grid, located, |_, lon, lat| {
            counts.viewport_total += 1;
            if !counts.map_aggregated {
                let (gx, gy) = grid.cell_of(lon, lat);
                let cell = gx as usize * grid.rows as usize + gy as usize;
                counts.map_aggregated = seen[cell];
                seen[cell] = true;
            }
        });
        counts
    }
    fn layout(&self, geometry: &[f64], grid: GridParams, located: i64) -> MapLayout {
        let mut cells = vec![Cell::default(); grid.cols as usize * grid.rows as usize];
        let mut counts = MapCounts::default();
        counts.located_total = self.visible(geometry, grid, located, |o, lon, lat| {
            counts.viewport_total += 1;
            let (gx, gy) = grid.cell_of(lon, lat);
            let index = gx as usize * grid.rows as usize + gy as usize;
            let cell = &mut cells[index];
            if cell.count == 0 {
                cell.index = index;
                cell.first = o;
                cell.bounds = [lon, lat, lon, lat];
            } else {
                counts.map_aggregated = true;
                let b = &mut cell.bounds;
                *b = [b[0].min(lon), b[1].min(lat), b[2].max(lon), b[3].max(lat)];
            }
            cell.count += 1;
            cell.sum[0] += lon;
            cell.sum[1] += lat;
        });
        cells.retain(|c| c.count > 0);
        MapLayout {
            counts,
            cells: cells.into_boxed_slice(),
        }
    }

    fn for_each(&self, mut f: impl FnMut(u32)) {
        match self {
            Selection::All(n) => (0..*n).for_each(f),
            Selection::Some(v) => v.iter().for_each(|o| f(*o)),
        }
    }
}

#[derive(Debug, Default)]
pub struct Stats {
    pub searches: AtomicU64,
    pub geometry_loads: AtomicU64,
    pub map_scans: AtomicU64,
    pub overloaded: AtomicU64,
    pub cancelled_statements: AtomicU64,
}

#[derive(Clone)]
pub struct AtlasDb {
    pool: Pool,
    settings: Arc<Settings>,
    permits: Arc<Semaphore>,
    cache: Cache<CacheKey, CacheValue>,
    pages: Cache<PageKey, Arc<Page>>,
    indexes: Cache<i32, Arc<SearchIndex>>,
    pub stats: Arc<Stats>,
}

/// One request's pooled connection. A statement that is still running when the session is
/// dropped (the client went away or the request timed out) is cancelled, and the connection is
/// detached from the pool and closed once the cancel has been sent: it never carries another
/// request's statement, and a late cancel can only hit the abandoned statement. Every completed
/// statement, successful or not, leaves the session reusable.
struct Session {
    client: Option<Object>,
    busy: bool,
    stats: Arc<Stats>,
}

impl Session {
    fn client(&self) -> &Object {
        self.client
            .as_ref()
            .expect("session holds its client until dropped")
    }

    async fn query(
        &mut self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Vec<Row>, tokio_postgres::Error> {
        self.busy = true;
        let result = self.client().query(sql, params).await;
        self.busy = false;
        result
    }

    // A dense run is one B-tree range. Sparse selections and overlapping
    // singletons still need the exact ordinal set. Both use a single exchange.
    async fn summary_rows(
        &mut self,
        partition: i32,
        ordinals: &[i32],
        lookup: bool,
    ) -> Result<Vec<Row>, tokio_postgres::Error> {
        // With no dictionary in memory, resolve only the labels used by this page.
        // The correlated probes use the (release_key, ordinal) primary key.
        let columns = if lookup {
            " (SELECT value FROM atlas.dictionary WHERE release_key = r.release_key AND ordinal = r.tag_ref),
              (SELECT value FROM atlas.dictionary WHERE release_key = r.release_key AND ordinal = r.scientific_ref),
              (SELECT value FROM atlas.dictionary WHERE release_key = r.release_key AND ordinal = r.common_ref),
              (SELECT value FROM atlas.dictionary WHERE release_key = r.release_key AND ordinal = r.location_ref)"
        } else {
            "tag_ref, scientific_ref, common_ref, location_ref"
        };
        let sql = format!(
            "SELECT ordinal, source_id, lon, lat, {columns} FROM atlas.records_{partition} r WHERE ordinal "
        );
        self.busy = true;
        let result = if contiguous(ordinals) {
            self.client()
                .query_typed(
                    &(sql + "BETWEEN $1 AND $2"),
                    &[
                        (&ordinals[0], Type::INT4),
                        (&ordinals[ordinals.len() - 1], Type::INT4),
                    ],
                )
                .await
        } else {
            self.client()
                .query_typed(&(sql + "= ANY($1)"), &[(&ordinals, Type::INT4_ARRAY)])
                .await
        };
        self.busy = false;
        result
    }

    // Consume big dictionaries as rows arrive. The cancellation guard stays armed
    // through the last row, including when a client disconnects mid-stream.
    async fn query_each(
        &mut self,
        sql: &str,
        key: i32,
        mut consume: impl FnMut(Row),
    ) -> Result<(), tokio_postgres::Error> {
        self.busy = true;
        let result = async {
            let stream = self.client().query_raw(sql, [&key]).await?;
            let mut rows = std::pin::pin!(stream);
            while let Some(row) = rows.try_next().await? {
                consume(row);
            }
            Ok(())
        }
        .await;
        self.busy = false;
        result
    }

    async fn query_one(
        &mut self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Row, tokio_postgres::Error> {
        self.busy = true;
        let result = self.client().query_one(sql, params).await;
        self.busy = false;
        result
    }

    async fn query_opt(
        &mut self,
        sql: &str,
        params: &[&(dyn ToSql + Sync)],
    ) -> Result<Option<Row>, tokio_postgres::Error> {
        self.busy = true;
        let result = self.client().query_opt(sql, params).await;
        self.busy = false;
        result
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        if !self.busy {
            return;
        }
        let Some(object) = self.client.take() else {
            return;
        };
        // Out of the pool for good; the pool opens a fresh connection when it needs one.
        let client = Object::take(object);
        self.stats
            .cancelled_statements
            .fetch_add(1, Ordering::Relaxed);
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            let token = client.cancel_token();
            handle.spawn(async move {
                let _ = token.cancel_query(NoTls).await;
                drop(client);
            });
        }
    }
}

fn contiguous(ordinals: &[i32]) -> bool {
    ordinals.len() > 1
        && ordinals
            .windows(2)
            .all(|pair| pair[0].checked_add(1) == Some(pair[1]))
}

fn elapsed_ms(started: Instant) -> f64 {
    started.elapsed().as_secs_f64() * 1000.0
}

impl AtlasDb {
    pub fn new(mut pg_config: tokio_postgres::Config, settings: Settings) -> anyhow::Result<Self> {
        let timeout_ms = settings.statement_timeout.as_millis();
        // Custom plans: the best plan depends on how many dictionary entries a term matches.
        pg_config.options(format!(
            "-c statement_timeout={timeout_ms} -c idle_in_transaction_session_timeout=10000 \
             -c plan_cache_mode=force_custom_plan"
        ));
        if pg_config.get_application_name().is_none() {
            pg_config.application_name("tree-atlas-server");
        }
        pg_config.connect_timeout(Duration::from_secs(5));
        let manager = Manager::from_config(
            pg_config,
            NoTls,
            ManagerConfig {
                recycling_method: RecyclingMethod::Fast,
            },
        );
        let pool = Pool::builder(manager)
            .max_size(settings.pool_max)
            .runtime(Runtime::Tokio1)
            .wait_timeout(Some(settings.pool_wait))
            .create_timeout(Some(Duration::from_secs(5)))
            .recycle_timeout(Some(Duration::from_secs(2)))
            .build()?;
        Ok(Self {
            pool,
            permits: Arc::new(Semaphore::new(settings.search_concurrency.max(1))),
            // Reserve a small part of the existing budget for fast revisits across
            // releases. Large dictionaries must not evict these pages in one load.
            pages: Cache::builder()
                .max_capacity(settings.cache_bytes / 8)
                .weigher(page_weight)
                .build(),
            indexes: Cache::builder()
                .max_capacity(settings.cache_bytes / 5)
                .weigher(|_: &i32, index: &Arc<SearchIndex>| index.weight())
                .build(),
            cache: Cache::builder()
                .max_capacity(
                    settings.cache_bytes - settings.cache_bytes / 8 - settings.cache_bytes / 5,
                )
                .weigher(weigh)
                .build(),
            settings: Arc::new(settings),
            stats: Arc::new(Stats::default()),
        })
    }

    async fn session(&self) -> Result<Session, ApiError> {
        Ok(Session {
            client: Some(self.pool.get().await?),
            busy: false,
            stats: self.stats.clone(),
        })
    }

    /// Runs an expensive step with a concurrency permit, waiting at most `search_queue_wait`.
    async fn limited<T, F>(&self, work: F) -> Result<T, ApiError>
    where
        F: std::future::Future<Output = Result<T, ApiError>>,
    {
        let permit = tokio::time::timeout(self.settings.search_queue_wait, self.permits.acquire())
            .await
            .map_err(|_| {
                self.stats.overloaded.fetch_add(1, Ordering::Relaxed);
                ApiError::Overloaded(
                    "overloaded",
                    "Too many searches are running. Try again shortly.".into(),
                )
            })?
            .map_err(|_| ApiError::Unavailable("search limiter closed".into()))?;
        let result = work.await;
        drop(permit);
        result
    }

    pub async fn health(&self) -> Result<(String, i64), ApiError> {
        let mut session = self.session().await?;
        let row = session
            .query_one(
                "SELECT current_setting('server_version'), (SELECT count(*) FROM atlas.active_releases)",
                &[],
            )
            .await?;
        Ok((row.get(0), row.get(1)))
    }

    pub async fn manifest(&self) -> Result<Value, ApiError> {
        let mut session = self.session().await?;
        let catalogue = session
            .query_opt(
                "SELECT published_at, provenance, dataset_order FROM atlas.catalogue WHERE id = 1",
                &[],
            )
            .await?;
        let rows = session
            .query(
                "SELECT r.dataset_meta FROM atlas.active_releases r
                 LEFT JOIN atlas.catalogue c ON c.id = 1
                 ORDER BY array_position(c.dataset_order, r.dataset) NULLS LAST, r.dataset",
                &[],
            )
            .await?;
        let Some(catalogue) = catalogue else {
            return Err(ApiError::NotFound(
                "no_catalogue",
                "No catalogue has been imported.".into(),
            ));
        };
        let datasets: Vec<Value> = rows.into_iter().map(|r| r.get(0)).collect();
        Ok(json!({
            "version": 1,
            "publishedAt": catalogue.get::<_, String>(0),
            "provenance": catalogue.get::<_, String>(1),
            "datasets": datasets,
        }))
    }

    /// The validated release `release` of `dataset`, active or archived.
    pub async fn release(
        &self,
        dataset: &str,
        release: &str,
    ) -> Result<Arc<ReleaseData>, ApiError> {
        let value = self
            .cache
            .try_get_with(CacheKey::Release(release.to_owned()), async {
                let data = self.load_release(release).await?;
                Ok::<_, ApiError>(CacheValue::Release(Arc::new(data)))
            })
            .await
            .map_err(|e| (*e).clone())?;
        let CacheValue::Release(data) = value else {
            unreachable!("release cache holds releases")
        };
        if data.dataset != dataset {
            return Err(not_found_release(dataset, release));
        }
        Ok(data)
    }

    async fn load_release(&self, release: &str) -> Result<ReleaseData, ApiError> {
        let mut session = self.session().await?;
        let row = session
            .query_opt(
                "SELECT key, dataset, expected_count, expected_located_count, dataset_meta,
                        id_alphabet, id_max_chars,
                        (SELECT max(ordinal) FROM atlas.dictionary WHERE release_key = r.key)
                 FROM atlas.servable_releases r WHERE r.release = $1",
                &[&release],
            )
            .await?;
        let Some(row) = row else {
            return Err(not_found_release("", release));
        };
        let key: i32 = row.get(0);
        let count = row.get::<_, Option<i32>>(7).map_or(0, |i| i as usize + 1);
        let alphabet: String = row.get(5);
        let mut id_alphabet: Vec<char> = alphabet.chars().collect();
        id_alphabet.sort_unstable();
        Ok(ReleaseData {
            key,
            dataset: row.get(1),
            release: release.to_owned(),
            expected_count: i64::from(row.get::<_, i32>(2)),
            expected_located: i64::from(row.get::<_, i32>(3)),
            dataset_meta: row.get(4),
            word_count: count,
            deep_pages: AtomicU64::default(),
            id_alphabet,
            id_max_chars: usize::try_from(row.get::<_, i32>(6)).unwrap_or(0),
        })
    }

    async fn search_index(&self, rel: &ReleaseData) -> Result<Arc<SearchIndex>, ApiError> {
        self.indexes
            .try_get_with(rel.key, self.read_index(rel))
            .await
            .map_err(|e| (*e).clone())
    }

    async fn read_index(&self, rel: &ReleaseData) -> Result<Arc<SearchIndex>, ApiError> {
        let count = rel.word_count;
        let mut session = self.session().await?;
        let mut values = Vec::with_capacity(count);
        let mut normalized = Dictionary::with_capacity(count);
        let mut spelling_uses = Vec::with_capacity(count);
        let mut fields = Vec::with_capacity(count);
        let mut value_records = Vec::with_capacity(count);
        let sql = "SELECT value, normalized, spelling_uses, fields, value_records
                   FROM atlas.dictionary WHERE release_key = $1 ORDER BY ordinal";
        session
            .query_each(sql, rel.key, |word| {
                values.push(word.get(0));
                normalized.push(word.get::<_, &str>(1));
                spelling_uses.push(u32::try_from(word.get::<_, i32>(2)).unwrap_or(0));
                fields.push(u8::try_from(word.get::<_, i16>(3)).unwrap_or(0));
                value_records.push(u32::try_from(word.get::<_, i32>(4)).unwrap_or(0));
            })
            .await?;
        if values.len() != count {
            return Err(ApiError::Unavailable(
                "Missing search dictionary entries.".into(),
            ));
        }
        Ok(Arc::new(SearchIndex {
            values,
            normalized,
            spelling_uses,
            fields,
            value_records,
        }))
    }

    /// Exact coordinates of every record in ordinal order, `[lon0, lat0, lon1, ...]`.
    async fn geometry(&self, rel: &ReleaseData) -> Result<Arc<Vec<f64>>, ApiError> {
        let key = rel.key;
        let value = self
            .cache
            .try_get_with(CacheKey::Geometry(key), async {
                self.limited(async {
                    self.stats.geometry_loads.fetch_add(1, Ordering::Relaxed);
                    let mut session = self.session().await?;
                    let row = session
                        .query_one(
                            "SELECT coordinates FROM atlas.release_geometry WHERE release_key = $1",
                            &[&key],
                        )
                        .await?;
                    let bytes: &[u8] = row.get(0);
                    let coordinates = bytes
                        .as_chunks::<8>()
                        .0
                        .iter()
                        .map(|c| f64::from_le_bytes(*c))
                        .collect::<Vec<f64>>();
                    Ok(CacheValue::Geometry(Arc::new(coordinates)))
                })
                .await
            })
            .await
            .map_err(|e| (*e).clone())?;
        let CacheValue::Geometry(geometry) = value else {
            unreachable!("geometry cache holds geometry")
        };
        Ok(geometry)
    }

    /// Matching record ordinals in publisher order.
    async fn term_matches(&self, rel: &ReleaseData, term: &str) -> Result<Arc<Vec<u32>>, ApiError> {
        let value = self
            .cache
            .try_get_with(CacheKey::Term(rel.key, term.to_owned()), async {
                let index = self.search_index(rel).await?;
                let community = term
                    .strip_prefix("community: ")
                    .filter(|_| rel.release == "lacounty-d95bbc8e9486b331");
                let matches = match community {
                    // Unicode normalization strips the middle dot separating street and label.
                    Some(label) => WordMatches::Sparse(community_refs(&index.values, &label.to_uppercase())),
                    None => matching_words(&index.normalized, term),
                };
                let ids = community.is_none() && rel.ids_may_contain(term);
                if !ids && matches!(&matches, WordMatches::Sparse(words) if words.is_empty()) {
                    // Nothing can match; no database work at all (this is what punctuation-only
                    // or otherwise trigram-free terms usually hit).
                    return Ok(CacheValue::Ordinals(Arc::new(Vec::new())));
                }
                self.limited(async {
                    self.stats.searches.fetch_add(1, Ordering::Relaxed);
                    let mut conditions = Vec::new();
                    let (kind, words): (&str, &(dyn ToSql + Sync)) = match &matches {
                        WordMatches::Sparse(indices) => {
                            if community.is_some() {
                                conditions.push("location_ref = ANY($1)");
                            } else if !indices.is_empty() {
                                conditions.push(
                                    "tag_ref = ANY($1) OR scientific_ref = ANY($1) OR common_ref = ANY($1) \
                                     OR location_ref = ANY($1)",
                                );
                            }
                            ("int4[]", indices)
                        }
                        WordMatches::Dense(bits) => {
                            conditions.push(
                                "get_bit($1, tag_ref) = 1 OR get_bit($1, scientific_ref) = 1 \
                                 OR get_bit($1, common_ref) = 1 OR get_bit($1, location_ref) = 1",
                            );
                            ("bytea", bits)
                        }
                    };
                    if ids {
                        conditions.push("search_id LIKE $2 ESCAPE '\\'");
                    }
                    let sql = format!(
                        "SELECT coalesce(array_agg(ordinal), '{{}}')
                         FROM atlas.records_{} WHERE ($1::{kind} IS NOT NULL) AND ($2::text IS NOT NULL)
                           AND ({})",
                        rel.key,
                        conditions.join(" OR ")
                    );
                    let pattern = like_pattern(term);
                    let mut session = self.session().await?;
                    let row = session.query_one(&sql, &[words, &pattern]).await?;
                    // PostgreSQL may combine partial aggregates in any order.
                    // Restore publisher order on the compact array before caching or paging.
                    let mut ordinals: Vec<i32> = row.get(0);
                    ordinals.sort_unstable();
                    Ok(CacheValue::Ordinals(Arc::new(
                        ordinals.into_iter().map(|o| o as u32).collect(),
                    )))
                })
                .await
            })
            .await
            .map_err(|e| (*e).clone())?;
        let CacheValue::Ordinals(ordinals) = value else {
            unreachable!("term cache holds ordinals")
        };
        Ok(ordinals)
    }

    async fn selection(
        &self,
        rel: &ReleaseData,
        term: &str,
        area: Option<Bounds>,
        geometry: &Arc<Vec<f64>>,
    ) -> Result<Selection, ApiError> {
        if term.contains(UNMATCHABLE) {
            return Ok(Selection::Some(Arc::new(Vec::new())));
        }
        let Some(area) = area else {
            if term.is_empty() {
                return Ok(Selection::All(rel.expected_count as u32));
            }
            return Ok(Selection::Some(self.term_matches(rel, term).await?));
        };
        let key = CacheKey::Area(rel.key, term.to_owned(), area.map(f64::to_bits));
        let value = self
            .cache
            .try_get_with(key, async {
                let base = if term.is_empty() {
                    Selection::All(rel.expected_count as u32)
                } else {
                    Selection::Some(self.term_matches(rel, term).await?)
                };
                let mut inside = Vec::new();
                base.for_each(|o| {
                    let (lon, lat) = (geometry[o as usize * 2], geometry[o as usize * 2 + 1]);
                    // `contains` in src/domain.ts; NaN (unlocated) never matches.
                    if lon >= area[0] && lon <= area[2] && lat >= area[1] && lat <= area[3] {
                        inside.push(o);
                    }
                });
                Ok::<_, ApiError>(CacheValue::Ordinals(Arc::new(inside)))
            })
            .await
            .map_err(|e| (*e).clone())?;
        let CacheValue::Ordinals(ordinals) = value else {
            unreachable!("area cache holds ordinals")
        };
        Ok(Selection::Some(ordinals))
    }

    /// Only immutable projections are shared. The order and split between the
    /// requested page and map singletons are part of the key, even when they overlap.
    async fn summaries(
        &self,
        rel: &ReleaseData,
        page: &[u32],
        singles: &[u32],
    ) -> Result<SummaryRows, ApiError> {
        if page.is_empty() && singles.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        let key = CacheKey::Summaries(rel.key, page.into(), singles.into());
        let value = self
            .cache
            .try_get_with(key, async {
                let rows = self.fetch_summaries(rel, page, singles).await?;
                Ok::<_, ApiError>(CacheValue::Summaries(Arc::new(rows)))
            })
            .await
            .map_err(|e| (*e).clone())?;
        let CacheValue::Summaries(rows) = value else {
            unreachable!("summary cache holds only ordered projections")
        };
        Ok(Arc::unwrap_or_clone(rows))
    }

    /// Return summaries in request order. The visible page and singletons may
    /// contain the same record, but SQL ANY returns just one row for that ordinal.
    async fn fetch_summaries(
        &self,
        rel: &ReleaseData,
        page: &[u32],
        singles: &[u32],
    ) -> Result<SummaryRows, ApiError> {
        let wanted: Vec<i32> = page.iter().chain(singles).map(|o| *o as i32).collect();
        let index = self.indexes.get(&rel.key).await;
        let mut session = self.session().await?;
        let rows = session
            .summary_rows(rel.key, &wanted, index.is_none())
            .await?;
        drop(session);
        let word = |row: &Row, field: usize| match &index {
            Some(data) => row
                .get::<_, Option<i32>>(field)
                .and_then(|i| data.values.get(i as usize))
                .cloned(),
            None => row.get::<_, Option<String>>(field),
        };
        let mut out = HashMap::with_capacity(rows.len());
        for row in rows {
            let lon: Option<f64> = row.get(2);
            let lat: Option<f64> = row.get(3);
            let summary = Summary {
                dataset: rel.dataset.clone(),
                source_id: row.get(1),
                position: lon.zip(lat).map(|(x, y)| [x, y]),
                tag: word(&row, 4),
                scientific_name: word(&row, 5),
                common_name: word(&row, 6),
                location: word(&row, 7),
            };
            out.insert(row.get::<_, i32>(0) as u32, summary);
        }
        let missing = || ApiError::Unavailable("Missing record in the selected release.".into());
        let overlap = out.len() != wanted.len();
        let markers = singles
            .iter()
            .map(|o| {
                if overlap {
                    out.get(o).cloned()
                } else {
                    out.remove(o)
                }
                .ok_or_else(missing)
            })
            .collect::<Result<_, _>>()?;
        let items = page
            .iter()
            .map(|o| out.remove(o).ok_or_else(missing))
            .collect::<Result<_, _>>()?;
        Ok((items, markers))
    }

    pub async fn query(&self, req: &QueryRequest) -> Result<QueryResponse, ApiError> {
        let started = Instant::now();
        // Do not admit long list scans to the page cache. Their map scope and
        // text selection remain reusable at every depth.
        let data = if self.settings.cache_bytes < 8 || req.offset > req.limit {
            self.query_page(req).await?
        } else {
            let page = self
                .pages
                .try_get_with(PageKey::from(req), async {
                    self.query_page(req).await.map(Arc::new)
                })
                .await
                .map_err(|e| (*e).clone())?;
            Arc::unwrap_or_clone(page)
        };
        Ok(QueryResponse {
            dataset: req.dataset.clone(),
            release: req.release.clone(),
            total: data.total,
            located_total: data.counts.located_total,
            viewport_located_total: data.counts.viewport_total,
            items: data.items,
            markers: data.markers,
            map_aggregated: data.counts.map_aggregated,
            spatial_ready: true,
            elapsed_ms: elapsed_ms(started),
        })
    }

    async fn query_page(&self, req: &QueryRequest) -> Result<Page, ApiError> {
        let rel = self.release(&req.dataset, &req.release).await?;
        let geometry = self.geometry(&rel).await?;
        let term = normalize_text(&req.q);
        let selection = self.selection(&rel, &term, req.area, &geometry).await?;

        // A null viewport (no part of the world visible) has no markers; totals are unchanged.
        let grid = req.viewport.map(|v| GridParams::from_viewport(v, req.zoom));
        let page = selection.page(req.offset, req.limit);

        let term_is_empty = term.is_empty();
        let scope = req.viewport.map(|viewport| {
            Box::new(MapScope {
                release: rel.key,
                term,
                area: req.area.map(|a| a.map(f64::to_bits)),
                viewport: viewport.map(f64::to_bits),
                zoom: req.zoom.to_bits(),
            })
        });
        if !req.include_markers || grid.is_none() {
            let counts = if let (Some(key), Some(grid)) = (scope, grid) {
                let value = self
                    .cache
                    .get_with(CacheKey::Map(key), async {
                        CacheValue::Map(selection.map_counts(&geometry, grid, rel.expected_located))
                    })
                    .await;
                let CacheValue::Map(counts) = value else {
                    unreachable!("map cache holds counts")
                };
                counts
            } else {
                // With no visible map, only a text filter on a partially located release
                // needs coordinates. An area filter already excluded every unlocated row.
                let located_total = match &selection {
                    Selection::All(_) => rel.expected_located,
                    Selection::Some(_)
                        if req.area.is_some() || rel.expected_located == rel.expected_count =>
                    {
                        selection.len() as i64
                    }
                    Selection::Some(rows) => rows
                        .iter()
                        .filter(|&&o| !geometry[o as usize * 2].is_nan())
                        .count() as i64,
                };
                MapCounts {
                    located_total,
                    ..Default::default()
                }
            };
            let (items, _) = if req.offset > req.limit && !page.is_empty() {
                // Repeated deep paging benefits from local label lookup too. Try
                // warming once per resident release. A solitary saved link or a
                // dictionary larger than an estimated quarter of its budget stays on SQL.
                if term_is_empty
                    && (rel.word_count as u64).saturating_mul(96) <= self.settings.cache_bytes / 20
                    && rel.deep_pages.fetch_add(1, Ordering::Relaxed) == 2
                {
                    self.search_index(&rel).await?;
                }
                self.fetch_summaries(&rel, &page, &[]).await?
            } else {
                self.summaries(&rel, &page, &[]).await?
            };
            return Ok(Page {
                total: selection.len() as i64,
                counts,
                items,
                markers: req.include_markers.then(Vec::new),
            });
        }

        let (Some(scope), Some(grid)) = (scope, grid) else {
            unreachable!("queries without a viewport returned above")
        };
        // Coalesce identical in-flight scans. Never cache response bodies or elapsed times.
        let value = self
            .cache
            .get_with(CacheKey::Layout(scope.clone()), async {
                self.stats.map_scans.fetch_add(1, Ordering::Relaxed);
                let layout = selection.layout(&geometry, grid, rel.expected_located);
                self.cache
                    .insert(CacheKey::Map(scope), CacheValue::Map(layout.counts.clone()))
                    .await;
                CacheValue::Layout(Arc::new(layout))
            })
            .await;
        let CacheValue::Layout(layout) = value else {
            unreachable!("layout cache holds map layouts")
        };
        let singles: Vec<u32> = layout
            .cells
            .iter()
            .filter(|c| c.count == 1)
            .map(|c| c.first)
            .collect();
        let (items, trees) = self.summaries(&rel, &page, &singles).await?;
        let mut trees = trees.into_iter();

        let mut markers = Vec::with_capacity(layout.cells.len());
        for cell in &layout.cells {
            if cell.count == 1 {
                markers.push(Marker::Tree {
                    tree: trees.next().expect("one summary per singleton"),
                });
            } else {
                let gx = (cell.index / grid.rows as usize) as i32;
                let gy = (cell.index % grid.rows as usize) as i32;
                let n = cell.count as f64;
                let [w, s, e, n_] = cell.bounds;
                markers.push(Marker::Cluster {
                    id: gy * 32 + gx + 1,
                    cell: format!("{gx}:{gy}"),
                    position: grid.badge_of(cell.sum[0] / n, cell.sum[1] / n, gx, gy),
                    count: cell.count,
                    zoom: grid.next_zoom,
                    members: req.zoom.floor() as i32 >= crate::grid::MAX_MAP_ZOOM
                        || crate::grid::inseparable(w, s, e, n_),
                });
            }
        }
        Ok(Page {
            total: selection.len() as i64,
            counts: layout.counts.clone(),
            items,
            markers: Some(markers),
        })
    }

    pub async fn cluster_members(
        &self,
        req: &ClusterMembersRequest,
    ) -> Result<ClusterMembersResponse, ApiError> {
        let started = Instant::now();
        let rel = self.release(&req.dataset, &req.release).await?;
        let grid = GridParams::from_viewport(req.viewport, req.zoom);
        let (cell_x, cell_y) = parse_cell(&req.cell, grid.cols, grid.rows)
            .ok_or_else(|| ApiError::BadRequest("invalid_cell", "Invalid cluster cell.".into()))?;
        let geometry = self.geometry(&rel).await?;
        let term = normalize_text(&req.q);
        let selection = self.selection(&rel, &term, req.area, &geometry).await?;
        let mut members = Vec::new();
        selection.for_each(|o| {
            let (lon, lat) = (geometry[o as usize * 2], geometry[o as usize * 2 + 1]);
            if !lon.is_nan() && grid.inside(lon, lat) && grid.cell_of(lon, lat) == (cell_x, cell_y)
            {
                members.push(o);
            }
        });
        let members = Selection::Some(Arc::new(members));
        let page = members.page(req.offset, req.limit);
        let (items, _) = self.summaries(&rel, &page, &[]).await?;
        Ok(ClusterMembersResponse {
            total: members.len() as i64,
            items,
            elapsed_ms: elapsed_ms(started),
        })
    }

    /// Ranked suggestions for the term (`rankSuggestions` in src/suggest.ts).
    pub async fn suggest(
        &self,
        dataset: &str,
        release: &str,
        q: &str,
    ) -> Result<SuggestResponse, ApiError> {
        let started = Instant::now();
        let rel = self.release(dataset, release).await?;
        let term = normalize_text(q);
        let values = if term.contains(UNMATCHABLE) {
            Vec::new()
        } else {
            let index = self.search_index(&rel).await?;
            crate::suggest::rank(
                &index.values,
                &index.normalized,
                &index.spelling_uses,
                &index.fields,
                &index.value_records,
                &term,
            )
        };
        Ok(SuggestResponse {
            values,
            elapsed_ms: elapsed_ms(started),
        })
    }

    pub async fn detail(
        &self,
        dataset: &str,
        release: &str,
        source_id: &str,
    ) -> Result<DetailResponse, ApiError> {
        let started = Instant::now();
        let rel = self.release(dataset, release).await?;
        if source_id.contains(UNMATCHABLE) {
            return Ok(DetailResponse {
                tree: None,
                elapsed_ms: elapsed_ms(started),
            });
        }
        let mut session = self.session().await?;
        let row = session
            .query_opt(
                &format!(
                    "SELECT d.canonical FROM atlas.records_{k} r
                     JOIN atlas.details_{k} d ON d.ordinal = r.ordinal
                     WHERE r.source_id = $1",
                    k = rel.key
                ),
                &[&source_id],
            )
            .await?;
        Ok(DetailResponse {
            tree: row.map(|r| r.get(0)),
            elapsed_ms: elapsed_ms(started),
        })
    }

    pub fn stats_snapshot(&self) -> Value {
        let status = self.pool.status();
        json!({
            "poolSize": status.size,
            "poolAvailable": status.available,
            "poolWaiting": status.waiting,
            "poolMax": status.max_size,
            "searchPermitsAvailable": self.permits.available_permits(),
            "cacheEntries": self.cache.entry_count() + self.pages.entry_count() + self.indexes.entry_count(),
            "pageEntries": self.pages.entry_count() + self.indexes.entry_count(),
            "pageBytes": self.pages.weighted_size(),
            "cacheBytes": self.cache.weighted_size() + self.pages.weighted_size() + self.indexes.weighted_size(),
            "indexBytes": self.indexes.weighted_size(),
            "searches": self.stats.searches.load(Ordering::Relaxed),
            "mapScans": self.stats.map_scans.load(Ordering::Relaxed),
            "geometryLoads": self.stats.geometry_loads.load(Ordering::Relaxed),
            "overloaded": self.stats.overloaded.load(Ordering::Relaxed),
            "cancelledStatements": self.stats.cancelled_statements.load(Ordering::Relaxed),
        })
    }
}

fn not_found_release(dataset: &str, release: &str) -> ApiError {
    let _ = dataset;
    ApiError::NotFound(
        "release_not_found",
        format!("Release {release} is unavailable."),
    )
}

fn parse_cell(cell: &str, cols: i32, rows: i32) -> Option<(i32, i32)> {
    let (xs, ys) = cell.split_once(':')?;
    let x: i32 = xs.parse().ok()?;
    let y: i32 = ys.parse().ok()?;
    (x >= 0 && x < cols && y >= 0 && y < rows).then_some((x, y))
}

#[cfg(test)]
mod search_tests {
    use super::*;

    #[test]
    fn frequent_tags_switch_to_an_exact_bitmap_including_the_partial_last_byte() {
        let mut words = vec![String::from("a"); MAX_INDEX_PROBES];
        let WordMatches::Sparse(ordinals) =
            matching_words(&Dictionary::from(words.as_slice()), "a")
        else {
            panic!("unexpected bitmap")
        };
        assert_eq!(ordinals.len(), MAX_INDEX_PROBES);
        words.extend(["a", "a", "b", "a", "b", "b", "b", "a", "a", "b", "a"].map(String::from));
        let WordMatches::Dense(bits) = matching_words(&Dictionary::from(words.as_slice()), "a")
        else {
            panic!("expected bitmap")
        };
        assert_eq!(bits.len(), words.len().div_ceil(8));
        assert_eq!(&bits[MAX_INDEX_PROBES / 8..], &[0b10001011, 0b00000101]);
        for (i, s) in words.iter().enumerate() {
            assert_eq!(bits[i / 8] & (1 << (i % 8)) != 0, s == "a");
        }
        let WordMatches::Sparse(few) = matching_words(&Dictionary::from(words.as_slice()), "b")
        else {
            panic!("expected list")
        };
        assert_eq!(few.len(), 5);
    }
    #[test]
    fn exact_county_label_ignores_street_and_other_communities() {
        let dictionary = [
            "WHITTIER",
            "WHITTIER · WEST WHITTIER",
            "FIRST ST · WHITTIER",
            "MAIN ST",
        ]
        .map(String::from);
        assert_eq!(community_refs(&dictionary, "WHITTIER"), [2, 0]);
        assert!(community_refs(&dictionary, "MAIN ST").is_empty());
        assert!(community_refs(&dictionary, "ITTIER").is_empty());
    }
}

#[cfg(test)]
mod viewport_batches {
    use super::*;

    #[test]
    fn every_lane_pattern_and_short_tail_preserves_the_original_scan_order() {
        let grid = GridParams::from_viewport([-1.0, -0.5, 1.0, 0.5], 5.0);
        for mask in 0..256 {
            let mut geometry = Vec::new();
            for i in 0..24 {
                let p = if mask & (1 << (i % 8)) == 0 {
                    match i / 8 {
                        0 => [f64::NAN, f64::NAN],
                        1 => [1.0f64.next_up(), 0.0],
                        _ => [0.0, (-0.5f64).next_down()],
                    }
                } else {
                    [[1.0, -0.5], [-1.0, 0.5], [0.0, 0.0]][i % 3]
                };
                geometry.extend(p);
            }
            for n in 0..=24 {
                let pairs = &geometry[..n * 2];
                let located = pairs
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .filter(|p| !p[0].is_nan())
                    .count() as i64;
                let mut expected = Vec::new();
                for (i, p) in pairs.as_chunks::<2>().0.iter().enumerate() {
                    if grid.inside(p[0], p[1]) {
                        expected.push((i as u32, p[0].to_bits(), p[1].to_bits()));
                    }
                }
                let mut actual = Vec::new();
                let selection = Selection::All(n as u32);
                assert_eq!(
                    selection.visible(pairs, grid, located, |o, x, y| actual.push((
                        o,
                        x.to_bits(),
                        y.to_bits()
                    ))),
                    located
                );
                assert_eq!(actual, expected);
            }
        }
    }

    #[test]
    fn batched_and_filtered_scans_agree_on_counts_singletons_and_aggregates() {
        let points: Vec<_> = (0..4099)
            .flat_map(|i| match i % 23 {
                0 => [f64::NAN, f64::NAN],
                1 => [-0.0, 0.0],
                2 => [1e-298, 1e-298],
                _ => [
                    ((i * 71) % 1301) as f64 / 500. - 1.,
                    ((i * 89) % 509) as f64 / 100. - 2.,
                ],
            })
            .collect();
        let n = (points.len() / 2) as u32;
        let located = points
            .as_chunks::<2>()
            .0
            .iter()
            .filter(|p| !p[0].is_nan())
            .count() as i64;
        let fast = Selection::All(n);
        let reference = Selection::Some(Arc::new((0..n).collect()));
        for bounds in [
            [-180., -90., 180., 90.],
            [-0.1, -0.04, 0.2, 0.5],
            [0., 0., 0., 0.],
            [0., 0., 1e-295, 1e-295],
            [2., 2., 3., 3.],
        ] {
            for zoom in [0., 3.6, 11., 18.] {
                let grid = GridParams::from_viewport(bounds, zoom);
                let a = fast.layout(&points, grid, located);
                let b = reference.layout(&points, grid, located);
                let c = fast.map_counts(&points, grid, located);
                let d = reference.map_counts(&points, grid, located);
                for other in [&b.counts, &c, &d] {
                    assert_eq!(a.counts.located_total, other.located_total);
                    assert_eq!(a.counts.viewport_total, other.viewport_total);
                    assert_eq!(a.counts.map_aggregated, other.map_aggregated);
                }
                assert_eq!(a.cells.len(), b.cells.len());
                for (x, y) in a.cells.iter().zip(b.cells.iter()) {
                    assert_eq!((x.index, x.first, x.count), (y.index, y.first, y.count));
                    assert_eq!(x.sum.map(f64::to_bits), y.sum.map(f64::to_bits));
                    assert_eq!(x.bounds.map(f64::to_bits), y.bounds.map(f64::to_bits));
                }
            }
        }
    }
}

#[cfg(test)]
mod ordered_span {
    use super::contiguous;
    #[test]
    fn only_a_strict_run_can_use_range_queries() {
        for sample in [
            &[][..],
            &[7],
            &[1, 1],
            &[1, 2, 4],
            &[4, 3],
            &[4, 5, 4],
            &[i32::MAX, 0],
        ] {
            assert!(!contiguous(sample));
        }
        assert!(contiguous(&[0, 1]));
        assert!(contiguous(&[2, 3, 4, 5, 6]));
        assert!(contiguous(&[i32::MAX - 1, i32::MAX]));
    }
}
