# Documentation

## Current

| Document                                            | What it covers                                                                                                        |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [Release criteria](release-criteria.md)             | The v1 definition of done: six gates, their checks and status, what is not in v1, the release procedure               |
| [Issue status](issue-status.md)                     | Issues #2–#18 mapped to gates, with what remains against each acceptance list                                         |
| [Architecture](architecture.md)                     | Why static immutable releases, how the browser loads them, the invariants                                             |
| [Backend](../backend/README.md)                     | The Rust and PostgreSQL service: running, importing, testing, API reference, limits, sizes (not used by the site yet) |
| [ADR 0002](adr/0002-rust-postgresql-backend.md)     | Why the backend is Rust and PostgreSQL beside the static site, and what remains open                                  |
| [Operations](operations.md)                         | Refresh, charset rules, re-normalisation, preparation, review, deployment and rollback                                |
| [Verification](verification.md)                     | What the current releases contain and what the automated checks prove                                                 |
| [Source register](source-apis/index.md)             | One page per source: interface, fields, identity, terms, limits; every published and withheld location                |
| [Source research](source-research.md)               | October 2026 survey of candidate inventories outside the register (Europe, East Asia, the Americas, Nepal)            |
| [Copernicus](copernicus.md)                         | The Street Tree Layer 2021 overlay: access, attribution, the unvalidated vector importer                              |
| [Search performance](search-performance.md)         | Current client measurements: split text index and geometry, London timings; raw results in the JSON file              |
| [Map imagery evaluation](map-imagery-evaluation.md) | Google, vector basemap, and street-level imagery options, with measurements, costs, terms, and a recommendation       |
| [UI components](ui-components.md)                   | Props, states, keyboard behaviour and motion rules of the shared controls                                             |

Licences and attribution for the data are in [NOTICE](../NOTICE); the code licence is in [LICENSE](../LICENSE).

## History

Dated records of earlier releases and of the closed Carbon/PostgreSQL pilot. They are kept for their evidence and are not updated.

| Document                                                                   | Date               |
| -------------------------------------------------------------------------- | ------------------ |
| [Verification, October 2026](history/verification-2026-10.md)              | 26–27 October 2026 |
| [Cold map profile](history/cold-profile.md)                                | 26–27 October 2026 |
| [Three-inventory engine benchmark](history/performance.md)                 | 26 October 2026    |
| [Six-inventory mobile measurements](history/mobile-performance.md)         | 26–27 October 2026 |
| [Six-inventory architecture comparison](history/mobile-architecture.md)    | 26 October 2026    |
| [Six-inventory mobile interface review](history/mobile-ui-review.md)       | 26 October 2026    |
| [Carbon pilot handover](history/carbon-pilot/handover.md)                  | 22 November 2026   |
| [Carbon pilot milestone and work queue](history/carbon-pilot/milestone.md) | 22 November 2026   |
| [Carbon pilot UI and UX review](history/carbon-pilot/ux-ui-review.md)      | 22 November 2026   |
| [Carbon pilot controls](history/carbon-pilot/ui-components.md)             | 22 November 2026   |

`performance.md`, `mobile-architecture.md` and `sources.md` in this folder are one-line pointers kept because `architecture.md` links to them.
