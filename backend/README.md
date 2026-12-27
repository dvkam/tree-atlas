# Tree Atlas backend (Rust and PostgreSQL)

An HTTP API that answers the same questions as the browser's search engine (`src/inventory.ts`): search, suggestions, record details and map markers, for every published release. It imports the immutable releases in `public/data` into PostgreSQL 19 and serves them with Rust.

The production build uses this service. The [public Pages site](https://dvkam.github.io/tree-atlas/) is deployed separately and uses the worker. See [ADR 0002](../docs/adr/0002-rust-postgresql-backend.md).

## Contents

- [Run it locally](#run-it-locally)
- [Import](#import)
- [Test](#test)
- [Configuration](#configuration)
- [API](#api)
- [Production frontend](#production-frontend)
- [Limits, timeouts and overload](#limits-timeouts-and-overload)
- [How a search is answered](#how-a-search-is-answered)
- [Measured performance](#measured-performance)
- [Operations: sizes, memory, retention](#operations-sizes-memory-retention)

## Run it locally

You need Rust 1.100.1 (`rust-toolchain.toml` selects it through rustup) and PostgreSQL 19 with the `pg_trgm` extension (part of the standard contrib package).

```sh
cd backend
cargo build --release

# A database the importer may write (it creates tables and partitions).
createdb tree_atlas
export DATABASE_URL=postgres://$USER@127.0.0.1:5432/tree_atlas

# Schema plus two cities from the repository's published data (paths are relative to the repo root).
cd ..
backend/target/release/tree-atlas-import --init-schema --data-dir public/data --dataset porto --dataset frankfurt

backend/target/release/tree-atlas-server          # listens on 127.0.0.1:8080
curl -s 127.0.0.1:8080/api/health
```

With Docker, `docker-compose.yml` at the repository root runs PostgreSQL, a one-shot import job and the server; see the comments in that file. It has not been verified with Docker yet.

## Import

```text
tree-atlas-import [--init-schema] [--data-dir public/data]
                  (--all | --dataset ID ...) [--include-archived] [--allow-unverified-identity]
tree-atlas-import --retire RELEASE --reason TEXT
```

- `--init-schema` applies `sql/schema.sql` (embedded in the binary). It is idempotent and never drops data.
- `--dataset`/`--all` import the release that `manifest.json` points to and make it the active one for its dataset. Releases already in the database are skipped; a validated but inactive release is activated.
- `--include-archived` also imports the selected datasets' archived releases (`releases/*/dataset.json` not in the manifest) so saved links keep working. They are servable but never active. This roughly doubles the database for cities with several retained releases.
- **A run is one publication, switched atomically.** First every release is imported and validated, each in its own transaction, without changing what the API serves. Then one transaction activates every release the manifest points to and writes the catalogue pointer (`atlas.catalogue`: publication date, provenance, curated dataset order). If any release fails, nothing is activated: the API keeps serving the previous publication in full, and the releases that did validate are kept, so a re-run only imports what is missing.

What an import checks, beyond what the browser checks:

- Every SHA-256 pin: descriptor (from the manifest), index, geometry and every detail shard.
- Everything `loadInventory` validates: counts and located counts, unique IDs, positions inside the dataset bounds, dictionary and shard references, and that every detail record matches its index row (names exactly, coordinates bit for bit).
- **Release identity.** The release ID ends in the first 16 hex digits of a SHA-256 over the provenance entry and every record (`scripts/prepare.ts`). The importer re-serialises what it parsed exactly as `JSON.stringify` would and recomputes that hash. A mismatch fails the import (override: `--allow-unverified-identity`). This proves that every number, including every coordinate digit, is stored as published. It holds for all 54 version-two and version-three releases in `public/data`; the three version-one releases predate the scheme and are imported with `identity_verified = false`.
- Ordinals come from the index, so search results keep the index order even if detail shards were ordered differently. Whether they were is reported (they never are in the published data).

Import is streamed: memory is bounded by the release's index (as in the browser) plus about 70 bytes per record, not by the release size. London (1.1 M records) imports in about 33 s with a peak of about 280 MB.

### Retiring a release

Rows can be inserted only while their release is loading and deleted only once it has been retired; content columns never change. The single supported removal path is

```sh
tree-atlas-import --retire vienna-e4fc6f34cf3af532 --reason "Superseded in 2026; saved links expire"
# or in SQL: SELECT atlas.retire_release('vienna-e4fc6f34cf3af532', 'reason');
```

It refuses the active release, drops the release's partitions, deletes its dictionary and coordinates, keeps the `atlas.releases` row as a tombstone (so the ID can never be reused for different content) and records the reason in `atlas.release_events`. **Caches:** a retired release disappears from the origin at once (404, `no-store`), but HTTP caches and CDNs in front of the API may keep serving its answers for up to a day plus an hour (the `Cache-Control` lifetime of release-scoped answers). Retire only releases whose saved links may expire anyway, or purge the CDN when it must disappear sooner. A running server keeps a retired release's metadata in its cache until restarted; requests for it then fail instead of serving stale data, so restart the server after retiring.

## Test

```sh
cd backend
cargo fmt --check
cargo clippy --all-targets -- -D warnings
TEST_DATABASE_URL=postgres://$USER@127.0.0.1:5432/postgres cargo test
```

`TEST_DATABASE_URL` must point to a server where the user may create databases; each integration test creates and drops its own. Without it the integration tests are skipped (CI sets `REQUIRE_TEST_DATABASE=1` so that skipping fails instead).

### Pagination bytes

Run `cargo test --locked --test api pagination_wire_bytes -- --nocapture` with `TEST_DATABASE_URL` set to measure compressed response bodies through the router. The synthetic Brussels fixture has 1,100 records. Each session requests three pages of 30 results with no search filter. Both paths fetch markers on page one. The second path adds `&includeMarkers=false` to pages two and three.

At zoom 13 with viewport `4.24,50.76,4.48,50.92`, retaining markers cut encoded body bytes by 50–51%. The table includes HTTP/1.1 requests, response headers, chunk framing and bodies, excluding TCP and TLS. Each value is the median of 11 local sessions per path after warmup, alternating the order. Each GET used a fresh connection with `Host: localhost`, `Accept-Encoding` set to the listed codec and `Connection: close`.

| Encoding | Markers every page | Markers once | Saved |
| -------- | -----------------: | -----------: | ----: |
| gzip     |           21,662 B |     11,552 B | 46.7% |
| br       |           20,323 B |     11,049 B | 45.6% |
| zstd     |           22,169 B |     11,788 B | 46.8% |

Savings depend on how many markers the map needs. The same viewport at zoom 12 saved 36–38% of HTTP bytes. A world viewport at zoom 10 saved only 1.7–1.8%. These figures describe API clients that opt in to retaining markers. The static browser engine does its own local pagination.

### Differential tests

The **differential test** compares the API with the browser engine on published releases, and every stored record with the release files. From the repository root, after `pnpm install` and a release build:

```sh
DATABASE_URL=postgres://$USER@127.0.0.1:5432/tree_atlas backend/tests/differential/run.sh porto frankfurt
```

A city may name an archived release (`porto:porto-ac49bc8ef867a843`). `DATA=backend/tests/fixtures/data` runs it on the test fixture instead. The query set covers genus names, rare and zero-match terms, one and two characters, upper case, Turkish İ and ı, diacritics, ß and `ss`, `×` and `x`, other folded letters, U+FFFD, lone surrogates, NUL, `%`, `_`, `\`, quotes, long input, whitespace, IDs and tags, each with and without area boxes, on the first, middle and last page, plus ranked suggestions with their field kinds, details (located, unlocated, unknown, from another city), a map that shows no part of the world, and map-marker conservation.

The normaliser is checked against every case of the shared contract `tests/fixtures/normalize-golden.json` at the repository root; the test fails if that file is missing or its `version` differs from `NORMALIZATION_VERSION` in `src/normalize.rs`. The fixture in `tests/fixtures` is generated by `node backend/tests/fixtures/generate.ts` with the repository's own packers and the static engine's answers. CI regenerates it and fails if anything changes, which catches drift between the two engines.

## Configuration

`tree-atlas-server` reads these environment variables (or the matching `--kebab-case` flags):

| Variable                                                                      | Default                    | Meaning                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                | –                          | PostgreSQL URL. A password in it must be percent-encoded (`@`, `:`, `/`, `%`, `#`, spaces). There is no default password. Use a role that can only read the `atlas` schema.                             |
| `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` or `PGPASSWORD_FILE`, `PGDATABASE` | –, `5432`, –, –, user name | Used when `DATABASE_URL` is unset: each part as it is, so any password works without encoding (`docker-compose.yml` does this). `PGPASSWORD_FILE` reads the password from a file, e.g. a Docker secret. |
| `BIND_ADDR`                                                                   | `127.0.0.1:8080`           | Listen address.                                                                                                                                                                                         |
| `DB_POOL_MAX`                                                                 | `16`                       | Maximum PostgreSQL connections.                                                                                                                                                                         |
| `POOL_WAIT_TIMEOUT_MS`                                                        | `1000`                     | How long a request waits for a free connection before it gets 503.                                                                                                                                      |
| `STATEMENT_TIMEOUT_MS`                                                        | `5000`                     | PostgreSQL `statement_timeout` for every statement.                                                                                                                                                     |
| `SEARCH_CONCURRENCY`                                                          | `4`                        | Searches and coordinate loads that may run at once.                                                                                                                                                     |
| `SEARCH_QUEUE_TIMEOUT_MS`                                                     | `2000`                     | How long a search may wait for a slot before it gets 503.                                                                                                                                               |
| `CACHE_MAX_BYTES`                                                             | `536870912`                | Weighted cache budget. One eighth holds repeat pages and one fifth holds search dictionaries. The remainder holds metadata, geometry, selections, layouts and ordered projections.                      |
| `REQUEST_TIMEOUT_MS`                                                          | `10000`                    | Whole-request limit (504); the request's statements are cancelled.                                                                                                                                      |
| `COMPRESSION`                                                                 | `true`                     | Compress responses (br, zstd, gzip). Turn off behind a compressing proxy.                                                                                                                               |
| `STATIC_DIR`                                                                  | unset                      | Optional directory to serve as the site, for example a `pnpm build` output.                                                                                                                             |
| `ARCHIVE_DIR`                                                                 | unset                      | Read-only data root for `/data/releases` and `/data/provenance`.                                                                                                                                        |
| `ENABLE_STATS`                                                                | `false`                    | Expose `/api/stats` (pool, limiter and cache counters).                                                                                                                                                 |
| `LOG_FORMAT`                                                                  | `text`                     | `json` for structured logs. `RUST_LOG` sets levels (default `info`).                                                                                                                                    |

Access logs contain method, path, status and latency, not query strings or bodies (search terms are not logged). `tree-atlas-server --healthcheck --bind-addr HOST:PORT` exits 0 when a server answers there (for container healthchecks).

`tree-atlas-import` reads the same connection settings (`DATABASE_URL`, or the `PG*` variables).

A read-only role for the server, created by the database owner after the first import:

```sql
CREATE ROLE tree_atlas_reader LOGIN PASSWORD '...';
GRANT USAGE ON SCHEMA atlas TO tree_atlas_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA atlas TO tree_atlas_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA atlas GRANT SELECT ON TABLES TO tree_atlas_reader;
```

## API

All responses are JSON. Errors have one shape, with a stable `code`:

```json
{
  "error": {
    "code": "invalid_bounds",
    "message": "Bounds must be [west, south, east, north] within the world."
  }
}
```

| Status | Codes                                                                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_json`, `invalid_query`, `invalid_identifier`, `query_too_long`, `invalid_bounds`, `invalid_zoom`, `invalid_pagination`, `invalid_source_id`, `invalid_cell` |
| 404    | `not_found` (unknown `/api/*` or `/data/*` path), `release_not_found`, `no_catalogue`                                                                                |
| 405    | `method_not_allowed`                                                                                                                                                 |
| 413    | `payload_too_large` (bodies over 64 KiB)                                                                                                                             |
| 503    | `overloaded`, `query_timeout`, `database_unavailable`; always with `Retry-After`                                                                                     |
| 504    | `request_timeout`                                                                                                                                                    |

Caching: release-scoped `GET` responses are `Cache-Control: public, max-age=86400, stale-while-revalidate=3600`: a release's content never changes, but it can be retired, so shared caches keep its answers for at most a day (plus an hour while revalidating; see [Retiring a release](#retiring-a-release)). Content-addressed static files served with `STATIC_DIR` (`/assets/`, `/data/releases/`) stay `immutable`; the manifest is `public, max-age=60, must-revalidate`; `POST` responses, health checks and errors are `no-store`. CORS allows any origin for `GET` and `POST` without credentials: this is a public, read-only API.

The manifest and dataset metadata endpoints return a weak `ETag`. Send its value in `If-None-Match` to revalidate cached metadata. A match returns `304 Not Modified` with no body. The same tag works across gzip, Brotli, zstd and uncompressed responses.

### `GET /api/health/live` and `GET /api/health`

`/api/health/live` answers `200 {"status":"up"}` whenever the process runs: the server binds before it touches the database, so liveness answers even when PostgreSQL accepts connections but never replies. In the background it verifies the schema and normalisation versions, each attempt bounded by `STATEMENT_TIMEOUT_MS`, retrying every 2 s. Until that succeeds, `/api/health` answers `503 {"status":"starting"}` (or `"schema_mismatch"`) and every `/api/v1/*` request answers 503 `not_ready` (or `schema_mismatch`): a mismatched database is never served. After that, `/api/health` is `200` only when PostgreSQL answers.

```json
{
  "status": "ready",
  "database": {
    "reachable": true,
    "postgres": "19.0 (Ubuntu 19.0-2.pgdg26.04+1)",
    "activeReleases": 9
  }
}
```

Otherwise `503 {"status":"degraded","database":{"reachable":false}}`.

### `GET /api/v1/manifest`

The `manifest.json` of the imported catalogue: active releases only, in the curated order of the published manifest.

### `GET /api/v1/datasets/{dataset}/{release}`

The `dataset.json` of any servable release, active or archived (saved links). 404 for unknown or retired releases.

### `POST /api/v1/query` (or `GET` with query parameters)

```json
{
  "dataset": "porto",
  "release": "porto-6be0471b6c303ac2",
  "q": "tilia",
  "area": null,
  "viewport": [-8.69, 41.14, -8.55, 41.19],
  "zoom": 13,
  "offset": 0,
  "limit": 30
}
```

`q` (≤ 500 UTF-16 units, default empty), `area` (optional bounds; only located records inside, edges inclusive), `viewport` and `zoom` (0–24) for the markers, `offset` (≥ 0) and `limit` (1–100, default 30). The `GET` form takes `viewport` and `area` as `w,s,e,n`: `/api/v1/query?dataset=porto&release=…&q=tilia&viewport=-8.69,41.14,-8.55,41.19&zoom=13`.

To page through a list while keeping the map unchanged, request the first page with markers (the default). For subsequent pages, send `"includeMarkers": false` in the JSON body or `&includeMarkers=false` on a GET. The server omits the `markers` field and preserves all counts and `mapAggregated`. Keep the previous markers until the dataset, release, search text, area, viewport or zoom changes. Then request markers again.

```json
{
  "dataset": "porto",
  "release": "porto-6be0471b6c303ac2",
  "total": 2676,
  "locatedTotal": 2676,
  "viewportLocatedTotal": 2676,
  "items": [
    {
      "dataset": "porto",
      "sourceId": "1",
      "position": [-8.661176779591438, 41.154706316195195],
      "tag": null,
      "scientificName": "Tilia platyphyllos",
      "commonName": "Tília-de-folha-grande",
      "location": null
    }
  ],
  "markers": [
    {
      "kind": "cluster",
      "id": 97,
      "cell": "0:3",
      "position": [-8.683350642277643, 41.169939614950714],
      "count": 15,
      "zoom": 14,
      "members": false
    },
    {
      "kind": "tree",
      "tree": {
        "dataset": "porto",
        "sourceId": "67690",
        "position": [-8.608790792611089, 41.183962316594105],
        "tag": null,
        "scientificName": "Tilia platyphyllos",
        "commonName": "Tília-de-folha-grande",
        "location": null
      }
    }
  ],
  "mapAggregated": true,
  "spatialReady": true,
  "elapsedMs": 1.1
}
```

(Shortened to one of 30 items and two of 53 markers.) `total`, the order of `items` and every summary equal what the browser engine returns. Matching is the browser's: the normalised term is a substring of the normalised source ID, tag, scientific name, common name or location (normalisation as in `src/normalize-text.ts`: NFKD, remove diacritics, lower case, fold letters such as `ß`→`ss` and `×`→`x`, collapse whitespace; see `src/normalize.rs` and the shared cases in `tests/fixtures/normalize-golden.json`). The database records which version of that contract its search columns were computed with, and the importer and server refuse a database computed with another version. A term containing a lone surrogate or NUL matches nothing, as in the browser.

Markers are the service's own: a screen grid of at most 30 × 30 cells of 60 CSS pixels over the viewport. A cell with one located match is a `tree` marker, a cell with more is a `cluster` with its count, the zoom to try next (never above 19, the closest map zoom) and `members`, which is true when no zoom separates its records: the query is at zoom 19, or at zoom 19 the records lie within one 44 px badge width of each other (the diagonal of their extent is at most 44 px). `viewport` may be `null` (the browser's `normalizeViewport` in `src/viewport.ts` returns null when the map shows no part of the world); there are then no markers and `viewportLocatedTotal` is 0, while totals and items are unchanged. Cluster counts plus tree markers equal `viewportLocatedTotal`, which equals the `total` of the same query with `area` set to the viewport. This differs from the browser's Supercluster markers; the count conservation is tested.

### `POST /api/v1/cluster-members`

The query body plus `"cell": "0:3"` from a cluster marker: `{ "total": 15, "items": [...], "elapsedMs": 0.9 }`, paged with `offset`/`limit`, in result order. `viewport` is required here.

**Map groups.** The browser engine lists the records of a Supercluster cluster that no zoom separates when its query carries `group: { id, part }`. Those IDs belong to Supercluster and mean nothing to the service. A client of the API does the same thing with a cluster marker whose `members` is true: it sends that marker's `cell` to `/api/v1/cluster-members` with the same `q`, `area`, `viewport` and `zoom`, and pages through the result; **Show all results** returns to `/api/v1/query`. A cell can also be listed when `members` is false, which is useful for a cluster the user does not want to zoom into. The listed records are exactly the cell's matches and their count is the marker's `count`; this is tested.

**When a cluster lists and when it zooms.** The rule follows the browser's: a cluster is listable only when the closest map zoom (19) would still draw its records as one badge; otherwise tapping it should zoom in. The browser decides with its closest-zoom partition (records within 44 px of each other at zoom 19 share a badge). The service decides per grid cell with a sufficient condition for that partition: the cell's records are within 44 px of each other at zoom 19 (their extent's diagonal is at most 44 px), so they can only ever be one badge. Records that are farther apart get `members: false` even when a chain of close neighbours would join them in the browser's partition; the client zooms, and at zoom 19 every grid cluster is listable (it cannot be zoomed further), which is also the browser's fallback at the closest zoom. A client therefore never offers a list for records that zooming would separate, and never needs to zoom past 19.

### `POST /api/v1/suggest` (or `GET /api/v1/suggest?dataset=…&release=…&q=…`)

`{ "dataset", "release", "q": "tilia" }` → `{ "values": [{ "text": "Tília", "field": "species" }, { "text": "Tilia x europeae", "field": "species" }, …], "elapsedMs": 0.04 }`: at most eight recorded values (tag, scientific, common and location strings) containing the normalised term, ranked as `src/suggest.ts` ranks them. A value is the set of dictionary strings with the same normalised text. Values rank by tier (exact match, prefix, the term starts a later word, inside a word; the best occurrence counts), then by the number of records containing the value in any field, each record counted once, then by the lowest dictionary index among its spellings. A value is shown in the spelling that the most fields use (ties: lowest index); spellings no record uses are ignored. `field` is `species` if any spelling is a scientific or common name, else `location`, else `tag`. The importer stores these statistics per dictionary string (schema version 5). Terms shorter than two UTF-16 units give none.

### `POST /api/v1/detail` (or `GET /api/v1/datasets/{dataset}/{release}/trees/{sourceId}`)

`{ "dataset", "release", "sourceId" }` → `{ "tree": { …the full record… }, "elapsedMs": 0.6 }`; `tree` is `null` for an unknown ID. In the `GET` form, percent-encode the ID.

## Production frontend

Use a new PostgreSQL 19 database when moving from normalisation version 1 to 2. Retain the old database and matching service for rollback. With `DATABASE_URL` pointing to the new database, dependencies installed and the release binaries built, run from the project root:

```sh
pnpm build
backend/target/release/tree-atlas-import --init-schema --data-dir public/data --all
STATIC_DIR="$PWD/dist" ARCHIVE_DIR="$PWD/public/data" backend/target/release/tree-atlas-server
```

Check `/api/health` and compare the active release IDs to `dist/data/manifest.json`. Serve the application, API and read-only archive on one origin. The archive mount exposes releases and provenance, while the application supplies the manifest, profiles and cards. Saved releases omitted from PostgreSQL use the archived worker files. Keep them available through an API outage, using a separate static origin behind the same reverse proxy if necessary. A stopped single server cannot deliver the application or its fallback.

The API build generates `data/profiles-v1/<release>.json` from the worker for search help. The browser checks the release, counts and record hash before using the service. It sends search terms, viewport, pages and selections to this host, omits unchanged markers on later pages, and resolves grid groups through the members endpoint. When the release is missing or the service fails, a notice appears and the same release opens locally. Switching engines clears the old group because grid cells and worker clusters have different identifiers. Reload to try the service again.

With Porto, London and Tokyo imported and the production build served at `127.0.0.1:8080`, run `pnpm test:api-browser` from the repository root. Set `ATLAS_TEST_PORT` to test another local port. The suite simulates a missing archive and service errors without changing the database.

## Limits, timeouts and overload

- Every statement runs with `statement_timeout` (`STATEMENT_TIMEOUT_MS`).
- A request is limited to `REQUEST_TIMEOUT_MS` as a whole (504). When a request times out or the client disconnects, its running statement is cancelled in PostgreSQL; nothing keeps running for a client that has gone.
- Waiting for a database connection is bounded (`POOL_WAIT_TIMEOUT_MS`), then 503 with `Retry-After: 1`.
- Searches and coordinate loads, the only expensive work, are limited to `SEARCH_CONCURRENCY` at once; a request waits at most `SEARCH_QUEUE_TIMEOUT_MS` for a slot, then gets 503. Details, pages of results and suggestions do not need a slot, so they stay fast while searches queue.
- Identical concurrent searches share one computation.
- A term that no dictionary string contains and that cannot occur in any source ID (it uses a character no normalised ID of the release contains, or is longer than every ID) is answered without touching the records. That covers punctuation-only input such as `%%%`.
- Request bodies are limited to 64 KiB; `q` to 500 UTF-16 units; `limit` to 100.

## How a search is answered

1. The server loads release metadata separately. A map visit reads the coordinates and resolves just the labels it needs by their dictionary keys. Text searches and suggestions load the release search index on demand. A run of deep pages can also populate a modest index. Each cache is bounded and entries may be evicted.
2. The selection for `(release, term)` is computed once: dictionary strings containing the term are found in memory; PostgreSQL returns the ordinals of records that reference one of them or whose normalised source ID contains the term (`LIKE` on a trigram index, or on a narrow partition scan for one- and two-character terms). An `area` is applied in memory to the exact coordinates and cached as its own selection.
3. Every response is then derived from the cached selection: the total, the page (one primary-key lookup per result row) and the markers (aggregated in memory over the selection's coordinates). Panning and zooming never re-run the search.

The cache is bounded by bytes (`CACHE_MAX_BYTES`, least recently used entries go first). Search results do not depend on the cache: a cold server returns the same answers.

## Measured performance

London (1,111,784 records), release build, PostgreSQL 19.0 with default settings, on a shared 12-core workstation, 15 December 2026. **Cold** means: server and PostgreSQL stopped, every PostgreSQL data file evicted from the operating system's page cache (`posix_fadvise`), both started again. One client on the same machine, requests in sequence unless stated. "First" is the first request for a term after the cold start (the very first request also loads the release's coordinates, about 18 MB). "Repeat" is an identical request answered from the cached selection, shown only to separate the two; it is not database performance.

| Request                          | First (cold) | Repeat |
| -------------------------------- | ------------ | ------ |
| `oak` (81,107 matches)           | 143 ms       | 8 ms   |
| `acer` (150,303)                 | 282 ms       | 7 ms   |
| `a` (1,104,371)                  | 407 ms       | 29 ms  |
| `1` (584,740; scans source IDs)  | 206 ms       | 17 ms  |
| `ti`                             | 51 ms        | 7 ms   |
| `zq`, `%%%` (no match possible)  | 1–2 ms       | 1 ms   |
| Whole city, no term              | 33 ms        | 30 ms  |
| `oak`, last page (offset 81,000) | 8 ms         | 6 ms   |
| Suggestions for `tilia`          | 2 ms         | 1 ms   |
| Detail                           | 12 ms        | 2 ms   |

Panning and zooming (a reproducible random walk over London, zoom 11–17, every viewport different, cold start before each set): no term, 100 views: p50 11 ms, p95 27 ms, worst 191 ms (the first). Eight terms × 25 views: p50 6 ms, p95 18 ms, worst 329 ms (the first view of `a`).

Concurrency, from a cold start: 25 clients × 100 mixed requests (varied terms, pages and viewports, 10 % suggestions, 10 % details): no errors, 890 requests/s, p95 49 ms, p99 341 ms. Overload: 40 concurrent punctuation-only terms all answer in under 200 ms; 200 concurrent distinct terms that each scan London's source IDs are answered or shed with 503 within 2.2 s; detail lookups during both stay under 70 ms, and no statement keeps running afterwards.

Import of London: 35 s, 278 MB peak memory.

## Operations: sizes, memory, retention

Measured on PostgreSQL 19.0 with default settings (`shared_buffers` 128 MB), December 2026:

|                          | Records   | Database size |
| ------------------------ | --------- | ------------- |
| London (current release) | 1,111,784 | 867 MB        |
| Vienna (current release) | 233,102   | 174 MB        |
| Per record, on average   |           | about 0.8 KB  |

Twenty-two releases with 4.27 M records (eleven cities, archives included) take 3.3 GB in total. Projection for `public/data` at the same rate: about 5.8 GB for the 44 current releases (7.6 M records) and about 8.4 GB with all 61 releases (`--include-archived`, 11.0 M records). Most of it is the full records (about 600 bytes each, as JSON); the searchable partitions and their indexes are about 180 bytes per record.

- **Server memory:** about 16 bytes per record of each release that has been queried (coordinates), plus selections at 4 bytes per matching record, bounded by `CACHE_MAX_BYTES`. London's coordinates are 18 MB.
- **Import memory:** the release's index plus about 70 bytes per record; London peaks at about 280 MB.
- **Retention:** releases are immutable and kept until retired explicitly (see [Retiring a release](#retiring-a-release)); downstream caches may serve a retired release for up to a day. Each monthly refresh (issue #13) adds a release; retire old ones when their saved links may expire. Archived releases are imported only on request.
- **Backups:** `pg_dump` of the `atlas` schema, or re-import from `public/data` (the releases there are the source of truth).
- **Upgrades:** the schema has a version (`atlas.schema_version`, currently 5) and the search columns record the normalisation contract version (`atlas.normalization`, currently 2). The importer refuses a database with another version, and the server reports it as `schema_mismatch` and serves no data from it; there is no migration from PR #23's version 2 (create a new database and re-import).
