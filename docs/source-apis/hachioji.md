# Hachiōji metropolitan roads · 八王子市

[東京都建設局, 街路樹（都道：多摩地域）](https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029) lists Hachiōji in its FY2024 survey. The [Tama CSV](https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_tama_gairoju.csv) retrieved 27 December 2026 covers multiple municipalities outside Tokyo’s 23 special wards.

The [MLIT 2026 boundary](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html) for code 13201 contained 12,782 points. The inner buffer removed 144 near the edge. The remaining 12,638 distinct points include 7,546 高木 and 5,092 中木 records. Medium plantings can include shrubs. This is a sample of metropolitan roads. Other city streets and parks are outside its scope.

## Reading the rows

- The six-digit ID is the original one-based row number in the full CSV excluding the header, valid in this release only. `028385` is ケヤキ on 野猿街道 at 139.4235161° E, 35.63951133° N.
- Search the Japanese `name`, municipality, `route_name`, `route_nickname`, `route_type` and `route` number. Three 不明 labels are unidentified. There are 80 other distinct plant labels. A route number does not identify a tree.
- The [API specification](https://spec.api.metro.tokyo.lg.jp/spec/t000014d2000000029-6cc166850be3001e81d59b14115c11a4-0) omits dimension units. Leave `height`, `perimeter` and `width` unknown in the atlas. Over 4,100 records have zero perimeter. No planting date, scientific name or individual survey date is inferred.

The tree coordinates are published longitude and latitude in degrees. The datum is unspecified. See the [joint boundary and position checks](../expansion/asia.md#metropolitan-roads-in-japan) and [adapter](../../scripts/asia/tama.py). The Tokyo Metropolitan Government and MLIT datasets are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja). Retain the adaptation and source credits in [NOTICE](../../NOTICE) and follow [Tokyo's terms](https://portal.data.metro.tokyo.lg.jp/terms/).
