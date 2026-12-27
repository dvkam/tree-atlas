# Calgary · Public Trees

[Public Trees](https://data.calgary.ca/d/tfs4-3wwa) covers public land managed by the City of Calgary. On 27 December 2026 the [catalogue](https://data.calgary.ca/api/views/tfs4-3wwa.json) showed a data update on 22 December. The 580,986 assets included 498,899 trees, 38,496 shrubs and 43,591 stumps. Tree Atlas selects only entries classified as `TREE`. These have 498,507 distinct positions.

## Reading the rows

- The searchable `wam_id` identifies each row in the release. For example, `T-11111` is a Green Spire linden in `YKV001`. The latter code comes from `tree_asset_cd` and identifies the community and park.
- Names combine the supplied genus, species and cultivar where available. Cultivars appear in quotation marks. In this release 13,227 trees have no common or scientific name.
- Positive diameters are in centimetres, measured at approximately 1.4 metres above ground. A zero value, asset date or valuation cannot establish a tree’s size, age or planting year.

The [adapter](../../scripts/civic/socrata.py) reads the city’s WGS 84 point geometry in batches of 25,000 assets, checking strictly increasing IDs and exact page lengths. It compares all category counts, distinct ID and point counts, total records and data modification time before and after acquisition.

Contains information licensed under the [Open Government Licence – City of Calgary](https://data.calgary.ca/d/Open-Data-Terms/u45n-7awa). Retain this acknowledgement in [NOTICE](../../NOTICE).
