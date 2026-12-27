# Rosario street census

The [Municipalidad de Rosario](https://datosabiertos.rosario.gob.ar/dataset/censo-arbolado-2015) published the 2015 street census through the Secretaría de Ambiente y Espacio Público, Dirección General de Parques y Paseos. This release covers all six districts. **140,892 records share their location with at least one other record.** A point may represent many trees along a street. Avoid using these coordinates to locate an individual trunk.

## Acquisition and identity

On 27 December 2026 the [downloader](../../scripts/download-south-america.ts) used the UTF-8 semicolon CSV [Censo de árboles 2015](https://datosabiertos.rosario.gob.ar/dataset/d0e52b4a-4f78-4980-9efe-1a40523c614f/resource/02b0f1e2-eea6-5495-abcc-8dcd36689acf/download/censo_a_publicar_0.csv). It omits the separate planting-site file. Every row reports `ARBOL` in `LugarDispoble`, including shrub records. The [catalogue](https://datosabiertos.rosario.gob.ar/api/3/action/package_show?id=censo-arbolado-2015) checksum and [DataStore totals](https://datosabiertos.rosario.gob.ar/api/3/action/datastore_search?resource_id=02b0f1e2-eea6-5495-abcc-8dcd36689acf&limit=1) before and after the CSV agreed with the 220,696 records. Review any change to the pinned SHA-256 before refreshing.

- All 220,696 `fid` values are distinct within this release. The geographic `long` and `lat` columns give 131,767 distinct coordinate pairs, with up to 388 records per point. The datum, survey method and individual observation dates are unspecified.
- `calle` and `DISTRITO` supply the location. House numbers and cross streets are omitted. The Spanish labels in `Especie` include common names and genera. Generic categories such as `ARBUSTO` and `SIN DETERMINAR` stay searchable as labels. Two damaged `CASTA?æO` strings remain in notes.
- `Altura` supplies metre classes. The 0–6 m display means under 6 m, stated in each affected record. The other classes are 6–12 m, 12–18 m and over 18 m. Units and measurement height for `Circunferecia` are unconfirmed, so the atlas omits that field.

## Reuse

The catalogue grants the Open Database License. Tree Atlas selected and formatted fields and produced a [separate adapted database](../../public/data/releases/rosario-291cb5b931fe4686/) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep attribution and licence notices and offer the adapted database when publicly using it or works produced from it.
