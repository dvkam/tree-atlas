# Bogotá heritage and public-interest register

Jardín Botánico de Bogotá - José Celestino Mutis publishes [Árbol patrimonial o de interés público. Bogotá D.C.](https://datosabiertos.bogota.gov.co/dataset/arboles-patrimoniales). This release covers that complete special register. Bogotá’s much larger Arbolado Urbano census is separate and remains outside this release.

The [city catalogue](https://datosabiertos.bogota.gov.co/api/3/action/package_search?q=%C3%A1rbol%20patrimonial) grants [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and links the [ArcGIS layer](https://geoportal.jbb.gov.co/agc/rest/services/IDECA/arbolpatrimonial/MapServer/0?f=json). Tree Atlas selected and formatted fields and requested WGS84 positions. Retain the credit, source, licence and description of changes.

## Acquisition and identity

On 27 December 2026 the [adapter](../../scripts/bogota.ts) checked the specific CKAN package, publisher, grant and service resource. The release uses the catalogue response retrieved at 04:18 UTC. The catalogue later returned HTTP 503. Future downloads require a successful licence check. The live layer returned the same count and object ID set before and after acquisition at 04:24 UTC. Each of the 214 responses matched its expected `OBJECTID` in one ordered page.

- `Codigo_Arbol` supplies 214 distinct 14-digit text keys, including leading zeros. Identity is release-scoped. The layer uses MAGNA-SIRGAS (EPSG:4686). ArcGIS output in EPSG:4326 agreed with `Longitud` and `Latitud` within 0.000000006° per axis across all 214 distinct points. This verifies consistency only.
- Of 214 records, 153 have heritage designations and 61 are of public interest. `Exaltacion`, `Biotipo` and the layer’s `CodLocalidad` dictionary describe each site. Nine localities are represented. The register includes 127 palms and one shrub. Addresses and free text are omitted.
- The atlas retains Spanish and scientific labels, trimming whitespace and suppressing an identical second label. The source marks 210 records `Existencia=SI`. These show the reported `Altura_Total` in metres. The other four say `NO`. They remain searchable at historical positions with an absence note and no displayed height. No removal event, individual survey date or present condition is inferred from the update timestamp.
