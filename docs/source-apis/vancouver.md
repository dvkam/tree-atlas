# Vancouver public trees

The City of Vancouver and Vancouver Board of Parks and Recreation publish [Public trees](https://opendata.vancouver.ca/explore/dataset/public-trees/). Contains information licensed under the [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/). Tree Atlas selects and adapts fields. This is the city’s boulevard and park register. The portal omits unlocated records and excludes private trees. Individual attributes may be years out of date.

## Acquisition and checks

On 26 December 2026, the [catalogue](https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/public-trees) count and data modification timestamp remained unchanged across the [CSV export](https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/public-trees/exports/csv). The [service totals](<https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/public-trees/records?select=count(*),count(asset_id),count(geom)&limit=1>) agreed with **184,468 distinct asset IDs** and as many geometries.

- The UTF-8 export uses a byte order mark and semicolons. IDs are release-scoped. GeoJSON `geom` longitude and latitude matched the reversed `geo_point_2d` fields for every record. There were 183,464 distinct positions, with up to 82 records at one point. No zero-coordinate sentinels appeared. The publisher cites a 2016 geospatial project without specifying survey datum or position accuracy.
- The inventory includes 848 planting sites and 559 stumps. They retain searchable categories without species or height. Another 142 rows carry unidentified labels and 62 have no name fields. Remaining labels combine the reported genus, species and cultivar where supplied. `NONE` means no cultivar. Genus-level labels may use `SPECIES`.
- Positive heights use metres. Diameter is in centimetres, but the measurement height is unspecified. The atlas does not infer a breast-height measurement or circumference. Fifteen readings over 300 cm are flagged in notes. Only local area is shown, excluding nearest addresses. No observation date or current condition is inferred.
