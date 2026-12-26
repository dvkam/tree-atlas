# Nottingham — not published

Reviewed 26 December 2026 for issue #14. The council publishes two distinct interfaces for maintained trees. Only the open-data service below was queried for records. Neither service is in a Tree Atlas downloader or release. See the [withheld locations](index.md#not-published).

## Council mapping layer

[Environment MapServer layer 42](https://maps164.nottinghamcity.gov.uk/server/rest/services/Core_services/Environment/MapServer/42?f=json) returned metadata with an Ordnance Survey notice (AC0000822898). The [mapping terms](https://maps.nottinghamcity.gov.uk/terms/) grant revocable, non-commercial viewing while the data are available. They prohibit copying, sublicensing and redistribution. Personal viewing gives no right to make a private copy or to host one behind a login. PSGA members have separate member terms.

The point schema uses EPSG:27700, `OBJECTID` and `TREECODE`. `HEIGHT_N` and `CROWN_SPREAD_RADIUS` are in metres. There is no trunk diameter field. Keep this layer excluded unless its own terms change or the rights holders authorize reuse.

The [2024 national catalogue entry](https://www.data.gov.uk/dataset/803fcb71-f5f6-49ef-90f2-d4d071d02e6d/trees-points-ncc-maintained) says “no conditions apply”. Its [legacy resource](https://www.opendatanottingham.org.uk/dataset.aspx?id=209) returned HTTP 503. It provides no basis for applying those words to layer 42.

## Separate open-data distribution

The council's [Trees (NCC Maintained)](https://geoportal-nottmcitycouncil.opendata.arcgis.com/datasets/854f59402043403eabce650cc7ab1150/about) has an explicit grant in [its own item metadata](https://www.arcgis.com/sharing/rest/content/items/854f59402043403eabce650cc7ab1150?f=json). The public item's `url` points to the FeatureServer. Both the service and [layer 63](https://services.arcgis.com/yvqphKcf9bBSnjX1/arcgis/rest/services/Trees__NCC_Maintained_/FeatureServer/63?f=json) return that same item ID. The grant names the Open Government Licence and links to [version 3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). That legal-text URL returned HTTP 403 here. The item and layer both give the following credit.

> Nottingham City Council. Contains OS data © Crown copyright [and database right] [year].

Before publication, recheck the grant and OGL text, resolve the bracketed attribution wording and year, and record the licence link and transformation in provenance. The two interfaces have different fields and extents. Equivalence of their records has not been established.

### Full retrieval check

- Layer 63 supports Query and Extract. With `where=1=1`, count and complete object-ID queries agreed before and after 23 serial pages ordered by `OBJECTID ASC` (maximum 2,000 rows per page). Each page matched its expected IDs. The layer edit timestamps were unchanged. This check cannot exclude every concurrent edit.
- All 45,810 rows had distinct nonblank `Tree_ID` values and finite British National Grid points (EPSG:27700). There were 45,795 distinct point pairs. Keep coincident records. Use `OBJECTID` for paging and scope `Tree_ID` to the release until persistence is documented. Confirm the position method and transformation before mapping.
- The item describes human inspections. Height and crown spread are rounded to the nearest 2 m. All spreads equalled twice the corresponding radius. Trunk diameter at breast height is estimated to the nearest 10 cm. `Trunk_DBH_cm` was missing or blank on 103 rows and zero on 1,926. Height was zero on 1,698 and spread on 1,725. Keep zero dimensions unknown.
- `Species` was missing or blank on 32 rows, `Common_Name` on 40. The text of `Age` included “stump” in 119 rows. Verify status semantics and preserve stumps and any felled or proposed records separately. `Created_Date` supplies no evidence of an inspection date.
