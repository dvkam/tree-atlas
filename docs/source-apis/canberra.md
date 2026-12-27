# Canberra · Australian Capital Territory

[ACTGOV Tree Assets](https://www.data.act.gov.au/Environment/ACTGOV-Tree-Assets/9qch-rvqr) covers assets owned or managed by City Services and Parks and Conservation Service across the territory. The [Socrata catalogue](https://www.data.act.gov.au/api/views/9qch-rvqr.json) reports an update on 19 December 2026. On 27 December 2026 the full collection returned 786,582 records at 786,421 separate positions. The collection can miss private, federal and other government trees.

## Reading the rows

- The service reports 454,846 street trees, 295,695 open-space trees, 21,674 median trees, 12,531 laneway trees and 1,836 reserve trees.
- The release uses `asset_id` as its key and searchable tag. Search `TREE1` for _Eucalyptus nicholii_ in Higgins. Botanical labels are present for 548,074 assets. Another 225,442 have no botanical name and 13,066 have the placeholder `Unknown sp.` The latter records carry a note.
- Search a suburb even when the name is missing. The operational state concerns the asset record. A status of `ACTIVE` cannot establish the tree’s condition. No residential address, owner detail or maintenance team is copied.

The [adapter](../../scripts/civic/canberra.py) reads the [CSV service](https://www.data.act.gov.au/resource/9qch-rvqr.csv) in ascending `asset_id` order, at most 25,000 rows per request. It checks every page size and compares all keys, occupied positions and distinct keys with the server totals. The counts and `rowsUpdatedAt` agreed before and after paging. This cannot rule out every same-count change. The geometry is the WGS 84 point supplied by Socrata.

© Australian Capital Territory. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep the credit and notice of adaptation in [NOTICE](../../NOTICE).
