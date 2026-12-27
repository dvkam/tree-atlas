# Dortmund

Stadt Dortmund’s Vermessungs- und Katasteramt and Grünflächenamt publish the [Baumkataster](https://open-data.dortmund.de/explore/dataset/baumkataster/) under [Datenlizenz Deutschland – Zero 2.0](https://www.govdata.de/dl-de/zero-2-0). Tree Atlas selects fields and adapts names, positions and district labels. The city combines existing records, imagery and other sources and continues to correct the register.

## Acquisition and checks

The [27 December 2026 acquisition](../../public/data/releases/dortmund-76293e25f9d9ceaf/provenance.json) has **155,592 municipal records**, all mapped. The importer checks the [catalogue](https://open-data.dortmund.de/api/explore/v2.1/catalog/datasets/baumkataster) licence, attribution, processing timestamps and totals around the CSV download. It reads `geo_point_2d` as latitude then longitude and checks every point against `ostwert` and `hochwert` interpreted as ETRS89 / UTM zone 32N. Independent GDAL conversion also matched every pair within 0.1 m. This confirms axis order and grid consistency. Survey accuracy is unknown.

- `id` is a unique text key within the release. The atlas preserves the colon and leading zeros. There are 155,584 distinct positions.
- `art_deutsc` and `art_botani` supply German and botanical labels. `UNBEKANNT` and blanks stay unknown. There are 684 records without names.
- Location joins distinct subdistrict and district labels from `ubz`, `statbezibe` and `stadtbezbe`. No street addresses are supplied.
- `pflanzjahr` supplies 74,724 planting years, some from older data. Creation and upload dates do not establish observations. The atlas does not infer measurement units or current condition.
