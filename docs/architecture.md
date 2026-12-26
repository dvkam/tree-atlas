# Architecture

## Decision

Publish immutable snapshots and switch the catalogue only when every source is ready. This keeps saved links reproducible even when a publisher changes its API or removes a record. Direct browser queries to municipal services would expose visitors to inconsistent paging, CORS failures and schema changes. The [publication tests](../tests/prepare.test.ts) exercise failure and reuse. CI compares release and provenance files with the previous Git tree.

The static site serves the complete inventory. Splitting text search from geometry lets people use the list when maps fail or load slowly. A preview can show positions before search is ready, so it must say that filters are pending. A partial count would be misleading. The [progressive loading journeys](../tests/browser/progressive.spec.ts) exercise the handoff.

## Ownership

| State                                | Owner and contract                                                                                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Published snapshot                   | [Preparation](../scripts/prepare.ts) and [schemas](../src/domain.ts) bind source evidence, records and release identity.                                                                                 |
| Committed search, area and selection | [Navigation](../src/navigation.ts) and the [explorer](../src/app.tsx) restore URL state. The [field](../src/inventory-search.tsx) owns the draft.                                                        |
| Query results and geometry           | The [worker](../src/inventory.worker.ts) answers the [typed protocol](../src/inventory-protocol.ts). The [client](../src/inventory-client.ts) retires stale requests.                                    |
| Viewport and map groups              | [Map](../src/map.tsx) and [viewport](../src/viewport.ts) control the camera. Panning alone leaves the list filter unchanged. [Group tests](../tests/browser/map-groups.spec.ts) verify exact membership. |

## Invariants

A record describes what its publisher observed. The same position can legitimately belong to several records. A source extent does not define a municipal boundary or establish census coverage. [Source notes](source-apis/index.md) explain the scope and reuse terms of each inventory. [Copernicus](copernicus.md) describes vegetation cover and cannot identify individual trees.

## Alternatives and backend

The [Rust and PostgreSQL decision](adr/0002-rust-postgresql-backend.md) covers the next online engine. It consumes the same releases and shares [normalisation cases](../tests/fixtures/normalize-golden.json). The static frontend stays independent for [v1](release-criteria.md). See [search measurements](search-performance.md), the [earlier mobile comparison](history/mobile-architecture.md) and [historical benchmarks](history/performance.md).
