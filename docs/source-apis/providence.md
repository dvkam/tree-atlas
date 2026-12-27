# Providence, Rhode Island

The City of Providence Forestry Division publishes the [Providence Tree Dataset](https://data.providenceri.gov/d/b77h-59tz) under the [Open Data Commons Attribution License 1.0](https://opendatacommons.org/licenses/by/1-0/). Tree Atlas selects and adapts fields. This separate adapted database is available under the same licence.

The catalogue describes a 2006 volunteer survey of street trees in sidewalks, planting strips and nearby verges, excluding parks and other public property. The rows were last updated on 28 April 2021. There are no individual observation dates. This historical inventory cannot establish present condition.

## Acquisition and checks

On 27 December 2026 the [catalogue](https://data.providenceri.gov/api/views/b77h-59tz.json) confirmed the owner, attribution, licence and historical revision. The [Socrata service](https://data.providenceri.gov/resource/b77h-59tz.json) returned **27,250 records**. Counts of records, distinct IDs and points agreed before and after retrieval, as did the row and view revisions.

- The source has no dedicated tree identifier. The downloader orders pages by Socrata system `:id`. Its opaque strings follow the server's internal order. The downloader checks the complete set for duplicate IDs and reconciles its size with the distinct count. Links use these keys only within this release.
- Every GeoJSON point falls within local bounds. There are 27,217 distinct longitude and latitude pairs. Survey datum and position accuracy are unspecified.
- `onstr` supplies the street alongside the tree. The property address and civic number are excluded. `spp` supplies 27,192 scientific labels including genera and cultivars. The atlas omits 57 unknown names and retains one `Empty Site` as a site label.
- The source does not establish the units of `dbh`. It is omitted. No height or circumference is inferred.
