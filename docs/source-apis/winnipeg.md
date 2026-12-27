# Winnipeg

City of Winnipeg Public Works publishes the [Tree Inventory](https://data.winnipeg.ca/d/hfwk-jp4h). Contains information licensed under the [Open Government Licence – Winnipeg](https://data.winnipeg.ca/stories/s/Open-Data-Licence/rwzh-4ijx/). Tree Atlas selects and adapts fields. The [catalogue](https://data.winnipeg.ca/api/views/hfwk-jp4h.json) has a generic [Canada licence](https://open.canada.ca/en/open-government-licence-canada) field and a municipal `Licence` field that explicitly names Winnipeg. The downloader checks both and verifies the local permission to adapt and distribute, including its required acknowledgement.

## Acquisition and checks

On 27 December 2026 the [Socrata service](https://data.winnipeg.ca/resource/hfwk-jp4h.json) returned **310,005 distinct tree IDs** in 13 numerically ordered pages. Counts of records, distinct IDs and points matched before and after retrieval. Both revision timestamps were unchanged. The importer verifies that the view identifier column is `tree_id`. Continuity across releases is unconfirmed, so keys remain release-scoped.

All rows have GeoJSON points, with 310,000 distinct longitude and latitude pairs. Projecting each pair to NAD83 / UTM zone 14N (EPSG:26914) agrees with the supplied `x` and `y` within one metre. This checks coordinate interpretation. Actual survey accuracy is unspecified.

## Fields and limits

- Public tree locations include 214,088 boulevards and 90,019 park sites. The atlas retains street, park, neighbourhood and location class. On 60 records the same label occurs in multiple fields. It omits the `Not In Park` placeholder and a numbered park label.
- Common and botanical names include genera and cultivars. The 761 `Unknown`, 12 `Not Available` and 14 `Not Suitable` labels stay out of species suggestions. The last category remains a searchable site label without planting or measurement fields.
- The atlas retains 309,863 positive breast-height diameters up to 300 cm. Another 35 measurements above that threshold remain in quality notes. Zero stays unknown. No girth is derived.
- Planting dates supply 66,000 years after excluding unsuitable sites. The source supplies no observation dates or current condition.
