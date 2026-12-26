# Architecture

## Decision

Publish immutable snapshots and switch the catalogue only when every source is ready. This keeps saved links reproducible even when a publisher changes its API or removes a record. Direct browser queries to municipal services would expose visitors to inconsistent paging, CORS failures and schema changes. The [publication tests](../tests/prepare.test.ts) exercise failure and reuse. CI compares release and provenance files with the previous Git tree.

The [service adapter](../src/inventory-api.ts) verifies the release and requests exact results from Rust. A healthy service skips the preview and the citywide geometry download. API failure opens the same snapshot in a worker and clears engine-specific cluster IDs. Pages uses the worker from the start. Splitting text search from geometry lets people use the list when maps fail or load slowly. A preview can show positions before search is ready, so it must say that filters are pending. A partial count would be misleading. The [progressive loading journeys](../tests/browser/progressive.spec.ts) exercise the handoff.

## Interfaces

- **Import** uses [`importInventory(datasetId, raw)`](../src/import.ts) to validate publisher records. [Preparation](../scripts/prepare.ts) binds the resulting trees to source evidence and publishes a release.
- **Query** uses [`loadInventory(base, dataset, signal)`](../src/inventory.ts) for one verified release. The worker and conformance tests share its `query`, `suggest`, `detail` and `dispose` methods. The [worker protocol](../src/inventory-protocol.ts) keeps React independent of the index implementation.
- **Use the app** through the [controls or `window.treeAtlas`](ui-components.md). Both dispatch the same actions. The [explorer](../src/city-explorer.tsx) publishes the committed view, results and selection together. The snapshot reports state to observers.

## Ownership

| State                                | Owner and lifetime                                                                                                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active release                       | [App](../src/app.tsx) resolves the saved release or the current catalogue entry. An unavailable pin requires explicit recovery.                                                                                                                         |
| Committed search, area and selection | [Navigation](../src/navigation.ts) reads the URL on history traversal. [Explorer navigation](../src/use-explorer-navigation.ts) writes it and retains the opener for return focus. The [field](../src/inventory-search.tsx) owns the unsubmitted draft. |
| Search session                       | [Inventory](../src/use-inventory.ts) opens one worker per visit or retry. Aborting the [client](../src/inventory-client.ts) retires pending requests. The [preview](../src/use-progressive-map.ts) closes after the first exact result.                 |
| Viewport and list                    | [TreeMap](../src/map.tsx) reports the settled camera. [Results](../src/use-results.ts) scope groups and pages to the release and filters. Panning alone leaves that scope intact.                                                                       |
| Local controls                       | [Near me](../src/location-button.tsx) discards a pending answer on navigation or a newer request. [Source notes](../src/source-footer.tsx) owns the disclosure.                                                                                         |
| Offline storage                      | [Verified assets](../src/verified-asset.ts) checks hashes on cache reads and bounds Cache Storage writes. Eviction or denied storage falls back to the network. The static site offers no guaranteed offline pack.                                      |

The [Carbon pilot and its frozen comparison data](history/carbon-pilot/milestone.md) remain separate from the public build. The static app has no dependency on either.

## Invariants

A record describes what its publisher observed. The same position can legitimately belong to several records. A source extent does not define a municipal boundary or establish census coverage. [Source notes](source-apis/index.md) explain the scope and reuse terms of each inventory. [Copernicus](copernicus.md) describes vegetation cover and cannot identify individual trees.

## Alternatives and backend

The [Rust and PostgreSQL decision](adr/0002-rust-postgresql-backend.md) covers the primary production engine. It consumes the same releases and shares [normalisation cases](../tests/fixtures/normalize-golden.json). The static frontend stays independent for [v1](release-criteria.md). See [search measurements](search-performance.md), the [earlier mobile comparison](history/mobile-architecture.md) and [historical benchmarks](history/performance.md).
