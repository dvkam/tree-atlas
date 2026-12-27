# Neuss

Stadt Neuss publishes [Baumbestand](https://opendata.rhein-kreis-neuss.de/explore/dataset/stadt-neuss-baumbestand/) through Rhein-Kreis Neuss. The [catalogue](https://opendata.rhein-kreis-neuss.de/api/explore/v2.1/catalog/datasets/stadt-neuss-baumbestand) specifies [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Tree Atlas selects and adapts fields. The register covers the areas managed by Stadtgrün Neuss and includes some shrubs. Further areas may follow.

## Acquisition and checks

The [27 December 2026 acquisition](../../public/data/releases/neuss-85c33d80d6640d4b/provenance.json) has **72,352 records**, including 49 searchable rows without coordinates. The importer checks processing timestamps, licence and counts around the CSV export. It reverses the `berechnung2` latitude and longitude pair. An independent [GeoJSON export](https://opendata.rhein-kreis-neuss.de/api/explore/v2.1/catalog/datasets/stadt-neuss-baumbestand/exports/geojson?select=column_1,berechnung2) matched every ID and location, including repetitions and missing points. The position method is unspecified.

- `column_1` is the original BaumID tag. Four IDs occur twice each at identical points, 110134, 153488, 167672 and 172833. Both rows remain. Only these repeated release keys add an occurrence suffix such as `172833:2` in CSV order.
- `column_4` and `column_3` give street or site and district. German and botanical names use `column_7` and `column_8`. Descriptions of unidentified trees and generic shrubs go into notes.
- `column_9` gives 67,615 usable planting years, often round decades. They may be estimates. Another 57 values fall outside 1000–2026 and appear in notes. No observation dates or confirmed measurement units are available.
