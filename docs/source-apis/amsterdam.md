# Amsterdam

## Interfaces and coverage

Reviewed 26 October 2026. Use the [v2 API documentation](https://api.data.amsterdam.nl/v1/docs/datasets/bomen@v2.html) and [dataset schema](https://schemas.data.amsterdam.nl/datasets/bomen/dataset); both identify v2 as stable. Version 1 documentation was still reachable but marked superseded, with support ending 19 September 2026. The tree master-record collection is `stamgegevens`. The other tables (management locations, inspections, work orders) are not additional tree inventories.

| Interface    | Official endpoint                                                         | Use in Tree Atlas                  |
| ------------ | ------------------------------------------------------------------------- | ---------------------------------- |
| REST         | [stamgegevens v2](https://api.data.amsterdam.nl/v1/bomen/v2/stamgegevens) | Inventory acquisition              |
| WFS          | [bomen v2](https://api.data.amsterdam.nl/v1/wfs/bomen/v2)                 | Documented alternative             |
| Vector tiles | [TileJSON](https://api.data.amsterdam.nl/v1/mvt/bomen/v2/tilejson.json)   | Documented alternative; zooms 7–15 |

Anonymous requests worked on 26 October 2026. The documentation announces API keys without a fixed introduction date. The published app reads its own release files and needs no upstream key.

The REST downloader requests `_format=geojson`, `_sort=id` and pages of 10,000. It follows validated pagination links and compares the total count before and after acquisition. IDs must increase strictly. GeoJSON returns CRS84 longitude and latitude; default REST coordinates use Dutch RD (`EPSG:28992`). Do not interpret RD coordinates as degrees.

The snapshot contains **326,518 records**. **24 records have no location** and remain searchable; for example record `3869075` has no point, species or planting year. No coordinate is invented. Another **30 records** (IDs 9441293–9441322) have numerically valid positions around 3.313604° E, 47.975237° N, in France. They retain their coordinates and a quality note. The default map view uses the Amsterdam area, rather than fitting those outliers. The vector tiles are useful for display but do not replace complete text search or pinned record details.

## Field rules

- `id` identifies a record within a release.
- `soortnaam` and `soortnaamTop` supply species names.
- `standplaatsGedetailleerd` supplies the preferred location description. `standplaats` is a category, not necessarily a street address.
- `jaarVanAanleg` describes placement. Zero means unknown. Implausible years `1` (IDs 1602973 and 5069938) and `15` (ID 8689678) become unknown, with the source value in a quality note.
- `mutatieDatum` is a data modification date, not a tree observation date.
- `boomhoogteklasseActueel` describes a height range: below 6 m, 6–9, 9–12, 12–15, 15–18, 18–24, or at least 24 m. Legacy values include 6–12 and 12–18 m; other codes mean unknown or not applicable. Preserve unrecognised source classes as notes.
- `stamdiameterklasse` describes diameter. Do not store it as measured circumference.

## Terms and implementation

The source labels the dataset “openbaar, tenzij anders aangegeven / behoudens uitzonderingen” (public unless stated otherwise / with exceptions). Do not relabel that statement as CC0 or another standard licence without evidence. Retain **Gemeente Amsterdam, Directie Verkeer en Openbare Ruimte** and the source terms in provenance.

Acquisition: [download-new-sources.mjs](../../scripts/download-new-sources.mjs). Normalization: [import-additional.ts](../../src/import-additional.ts). Tests: [import-additional.test.ts](../../src/import-additional.test.ts).
