# ADR 0002: A Rust and PostgreSQL service alongside the static site

- Status: accepted for the backend code; hosting and the frontend client are not decided.
- Date: 2026-12-15
- Context ADR: [Architecture](../architecture.md) (static hosting with an owned preparation pipeline), treated as ADR 0001.

## Context

Tree Atlas publishes 44 public tree inventories (7.6 M records) as immutable, hash-pinned static releases in `public/data`. The browser downloads a release's index into a Web Worker and searches it there. This works without a server, but London's complete index is a large download, phones pay for it in memory and time (#2), and rare substrings, single letters and deep pages are slow (#11). The owner has decided that the long-term backend is Rust with PostgreSQL.

PR #23 added such a service. A review found its search results correct but blocked the pull request: it deleted the GitHub Pages deployment, one client could exhaust it, it changed coordinates by one unit in the last place, nothing tested the service, and its performance figures were cache hits. This decision records how the reworked service is built and what stays static.

## Decision

1. **The published static releases remain the single source of truth.** The service imports them; it never derives records any other way. The import verifies every hash, every check the browser makes, and the release ID itself (a SHA-256 over provenance and records), so the database provably holds what was published, bit for bit.
2. **PostgreSQL 19 stores releases as immutable partitions.** One partition per release holds narrow searchable columns, another the full records. Content never changes after loading; a release is removed only through `atlas.retire_release()`, which refuses the active release and writes an audit event. Activation of a new release is atomic.
3. **The service answers exactly what the browser engine answers** for search totals, result order, summaries, ranked suggestions and details. A differential test against `loadInventory` runs in CI on every pull request, and both engines implement one normalisation contract (`src/normalize-text.ts`, `backend/src/normalize.rs`, shared cases in `tests/fixtures/normalize-golden.json`). Map markers are the service's own screen-grid clustering, with exact count conservation instead of Supercluster parity; a cluster that no zoom separates is flagged and listed through `cluster-members`, the counterpart of the browser's map groups.
4. **Searches are computed once and reused.** A `(release, term, area)` selection is computed once (dictionary matching in memory, record lookup in PostgreSQL), kept in a cache bounded by bytes, and every pan, zoom and page is derived from it with the release's exact coordinates in memory.
5. **The service protects itself.** Statement timeouts, cancellation of abandoned statements, a bounded connection wait, a concurrency limit for searches with a bounded queue, and fast 503 responses with `Retry-After`.
6. **What stays static for now:** the public site, its hosting on GitHub Pages and its deployment, the browser search engine, offline use, and saved links. The frontend does not call the service. The repository's Docker files describe a single-host deployment for evaluation only.

## Consequences

- Two engines must stay equal. The differential test and the generated fixture (checked in CI) make drift visible, but every change to search semantics now touches TypeScript and Rust, and the parity test must be kept current.
- The database is about 0.8 KB per record: about 5.8 GB for the current releases and 8.4 GB if every archived release is imported (PR #23's layout needed about 18.5 GB for the latter). Each monthly refresh adds one release per refreshed city until old ones are retired.
- The server's memory grows with the releases it serves (16 bytes per record for coordinates, 4 bytes per matching record per cached search), bounded by `CACHE_MAX_BYTES`.
- Import is fast and small (London: 33 s, 280 MB), so a refresh can run on modest hardware.
- Map markers differ in shape from the browser's when a client switches engines. A later frontend change must decide whether that is acceptable or adopt the same grid in the browser.
- Search is no longer bound by a phone's download and memory, but it needs a running service: availability, latency and cost become operational concerns.

## Open questions

- **Hosting (#16).** The planning ceiling is €30 per month, possibly a Raspberry Pi or another ARM64 host. The Rust code is portable and the container base images are multi-architecture, but nothing has been built or measured on ARM64, and the backup, restore and patch ownership questions of #16 remain open.
- **Storage.** About 5.8 GB now and 8.4 GB with archives, growing with each refresh. Which archived releases must stay servable for saved links, and for how long, is a policy decision; the retirement mechanism exists.
- **Refresh (#13).** The importer already stages, verifies and activates atomically, and a failed import leaves the previous release active. A scheduled job that downloads, prepares, publishes and imports, and the coverage card, are not built.
- **Frontend client.** Whether and how the site uses the service (an explicit build flag, a visible degraded mode instead of silent fallback, map markers) is a separate change, as is any move away from Pages.
- **Load and latency on target hardware.** The measured numbers come from a 12-core workstation with PostgreSQL's default settings. #2's phone measurements and a load test on the chosen host are still needed.
