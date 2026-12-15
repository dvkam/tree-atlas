# Architecture

The atlas publishes 44 source inventories across Europe. Coverage varies: some describe municipal trees, some cover a canton, and others select remarkable trees. Copernicus remains a separate live canopy overlay; its polygons are not individual species records.

## Decision

Prepare validated, immutable releases outside the browser and publish their manifest last. A small, verified spatial catalogue opens first. A quadtree selects aggregates or detail leaves for the viewport; each leaf normally contains at most 512 located records. Coincident records at the maximum tree depth may remain aggregated until full search is ready. The browser retains at most 16 leaves and fetches at most three at once. A viewport query caps individual records at 4,096 before further aggregation, then returns at most 1,000 markers. Leaf details allow selection before the global index is available.

In parallel, version-three releases load a complete compressed text index into a dedicated worker; search never waits for the spatial catalogue. London and the 34 new inventories use this format; nine unchanged current releases retain their version-two combined index. Exact geometry follows as a separate asset. Early map markers are unfiltered; the UI states that complete search is pending. Complete text search supplies full totals and suggestions before geometry is ready. The early map remains unfiltered until exact geometry is verified. Area queries wait without displaying partial results. Details can load independently from a selected text result. A geometry failure preserves text search and offers retry. The worker validates hashes and schemas, searches the complete snapshot and builds Supercluster indexes. Detailed records arrive on demand in 512-record shards, with four shards cached. Switching inventories disposes the worker and spatial session. Superseded viewport, search, suggestion and detail requests are aborted; the worker starts one search at a time and drops withdrawn requests before they start. A spatial failure displays a notice and falls back to the complete index. Saved releases without spatial assets use the original full-index path.

The main thread receives only a result page of 30 records and at most 1,000 map markers or clusters. Dense views coarsen clustering rather than truncate matching records. A cluster that stays grouped at the closest zoom lists its exact members through the same paginated interface. Map movement reuses the existing clustering index. The worker keeps the three most recent filters with their cluster indexes (at most 1.4 million points), so returning to a previous search does not rebuild them. Map views are converted to bounds as a pair: copies of the world shift back, a view across the antimeridian keeps the half with its centre, and a view beyond a pole has no markers.

The index and every query use one normaliser (`src/normalize-text.ts`). Its language-neutral golden cases in `tests/fixtures/normalize-golden.json` are the contract for any other implementation of the search.

Stored gzip bytes use opaque `.bin` filenames. This prevents static servers from treating file compression as HTTP content encoding before the worker checks the stored-byte hash. Descriptor and detail identities must agree with the pinned release. Original study releases remain readable through the version-one interface.

London raw JSON exceeds the JavaScript single-string limit. Preparation verifies its checksum as a stream, then parses feature batches and checks identities across batches. Each source’s immutable output is written before preparing the next source. Only small dataset metadata remains for the final manifest switch. A failed preparation may leave unused immutable files, but it cannot replace the active manifest.

## Alternatives and backend

Direct browser queries to WFS, ArcGIS and file downloads would move paging, CORS failures and changing schemas into each visitor's session. Loading all detailed records on the main thread would also impose unnecessary transfer and rendering work. Neither approach provides the current separation between complete search, bounded presentation and lazy details.

These 44 inventories use static hosting with an owned preparation pipeline; they do not yet require an always-running application API. Worker memory remains material; the London transfer comparison is recorded in [search performance](search-performance.md). Before broader expansion, measure representative phones and move assets to object storage as needed. Spatially partitioned indexes or a PostGIS-backed service become appropriate when client download and memory budgets, cross-country filters or incremental updates require them. TanStack Query caches requests; it does not replace data preparation or spatial indexing.

## Public interfaces and tests

Source import validates provider records and identity rules. The published catalogue interface validates descriptors, assets, release identity, complete query counts and lazy details, with MSW covering failures. Browser journeys cover search, map interactions, pagination, city changes and saved links. These are the three test interfaces agreed with the user.

## Invariants

- Source records are not biological identities. IDs are dataset-qualified; release-scoped IDs also require a release.
- Unknown measurements stay unknown; ranges remain ranges and age is not a planting year.
- Retrieval, publication and source reference dates remain distinct.
- Full-inventory publication fails if its bounds would exclude records. No proximity deduplication occurs.
- Failed imports cannot replace the valid manifest. Downloads failing validation never appear as zero results.
- Search, map and details use one immutable release. Saved releases remain available.
- Clustering changes presentation, not membership. Pagination does not cap the search.
- Source extent is not an administrative boundary or proof of complete physical-tree coverage.
- Copernicus coverage is vegetation, not individual species records.

See [measured performance and limitations](performance.md) and [source evidence](sources.md).

See [mobile architecture](mobile-architecture.md) for the cache, lossless encoding and partitioned-search comparison.

The country and inventory picker lists only published releases. Registered candidates without verified access or terms remain unavailable. A location name does not imply a city-wide census: national remarkable-tree collections, cantonal inventories and planting sites retain their source scope.

The [v1 release criteria](release-criteria.md) define when this design ships as v1; the [documentation index](README.md) lists current and historical documents.
