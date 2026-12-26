# Riga protected trees

Rīgas dome publishes [Rīgas dižkoku datubāze](https://data.gov.lv/dati/dataset/rigas-dizkoku-datubaze) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [licence record](https://data.gov.lv/dati/api/3/action/package_show?id=rigas-dizkoku-datubaze) describes trees protected locally under Riga municipal rule 154. Coverage is limited to this selection. Tree Atlas converts coordinates, selects fields and omits addresses.

## Acquisition and checks

On 26 December 2026 the [GeoPackage](https://data.gov.lv/dati/dataset/59301610-7d4b-4f79-9692-51f0fb86665e/resource/bd8b98a3-a98d-4fb0-8b34-6492b11b6cd9/download/rigas_dizkoku_datubaze.gpkg) contained **1,345 unique IDs and positions**. The importer checks catalogue size, database integrity, geometry layer, row count and every point header. It converts the GeoPackage easting and northing from LKS-2020 / Latvia TM (EPSG:10306) to WGS84.

For this snapshot all IDs, names and tags matched the city's separate [KML](https://data.gov.lv/dati/dataset/59301610-7d4b-4f79-9692-51f0fb86665e/resource/d387faca-531b-4d4c-b40a-6aa7922d1bdc/download/rigas_dizkoku_datubaze.kml). Each axis agreed within 0.000000001°. This checks the transform only. The catalogue does not explain the codes for precision (`precizitat`), category (`kateg`) or signs (`inform_zim`). The atlas leaves them uninterpreted.

- `gid` identifies records within the release. Tree number `koka_nr` retains leading zeros and suffixes. Two records share number 1934.
- `suga` supplies Latvian names including cultivars. One name is absent. Scientific names, dimensions, planting years, observation dates and live status remain unknown.
