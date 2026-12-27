# La Dorada municipal planting inventory

Alcaldía de La Dorada, Caldas publishes [ARBOLES_PLANAS](https://www.datos.gov.co/d/sfv6-4uvg) on Colombia’s open-data portal. Tree Atlas selected and formatted fields. The separate adapted inventory is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep the source credit, link, licence and description of changes. Share-alike applies to adaptations of this inventory.

## Acquisition and identity

On 27 December 2026 the [downloader](../../scripts/download-south-america.ts) checked the [official view](https://www.datos.gov.co/api/views/sfv6-4uvg.json), publisher and grant. Before and after the ordered [SoQL export](https://www.datos.gov.co/resource/sfv6-4uvg.json), view revisions, total records, distinct keys and point counts agreed. All 13,683 rows fit one page. The source row revision dates to December 2017. Metadata edits do not establish later field visits. The atlas leaves observation dates and current condition unknown.

- `objectid_1` is unique within this release. Both `objectid` and `id` repeat, including many zero values.
- The GeoJSON `the_geom` field has 12,872 distinct longitude and latitude pairs, with up to four records at one point. The importer checks all coordinates against a local extent. The datum of the original survey and position accuracy are unspecified. Separate `x` and `y` grid fields are omitted.
- `nombre` and `cientifico` supply Spanish and scientific labels, with duplicate labels shown once. The 27 `SP` or `Sp` placeholders stay unnamed. `Enredadera` is a category. Those records retain the scientific label when supplied. The inventory includes palms, climbers and shrubs.
- `nom_via`, `ubicacion` and `barrio` supply the street, site and neighbourhood. Underscores in streets display as spaces. `h_aprox` lacks a documented unit, so heights stay unknown.
