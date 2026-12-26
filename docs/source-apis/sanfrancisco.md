# San Francisco street inventory

San Francisco Public Works publishes the [San Francisco Street Tree Inventory](https://data.sfgov.org/d/tkzw-k3nq) under the [Open Data Commons PDDL](https://opendatacommons.org/licenses/pddl/1-0/). Tree Atlas selects and adapts fields from the [current service](https://data.sfgov.org/resource/tkzw-k3nq.json). This is the City and County of San Francisco’s inventory. Its entire published extent is north of the Los Angeles County release `lacounty-d95bbc8e9486b331`. The [catalogue](https://data.sfgov.org/api/views/tkzw-k3nq.json) records an in-place correction on 9 September 2026. Archived IDs and removal notifications are excluded.

## Acquisition and checks

On 26 December 2026, the service counted **144,783 distinct tree IDs** and **139,030 points** before and after acquisition. Both view revisions agreed and numeric IDs increased strictly across six pages. IDs are scoped to this release.

- The 5,753 rows lacking all three coordinate fields stay searchable. For all other records, WGS84 `point` WKT agreed with the separate longitude and latitude within 0.0000000001° per axis. The 131,828 distinct points include groups of up to 68 records. Internal agreement does not establish spatial accuracy.
- Although the catalogue describes a tree-only extract, 2,722 species labels mention planting sites, stumps, paving, basins or other vegetation. These records retain their labels and searchable categories. The atlas suppresses species and planting year for them, including conflicts where only one side of the name contains a site label.
- The atlas separates botanical and common names at `::`. 1,424 generic or ambiguous labels stay in notes and 1,210 rows lack a label. Spelling and cultivar names follow the publisher. No current occupancy, health or observation date is inferred.
- Planting years come from valid `planteddate` values. Street and neighborhood labels omit the address description. The catalogue defines `mapdbh` as diameter at breast height but gives no units, so the atlas omits it.
