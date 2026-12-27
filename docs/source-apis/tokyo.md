# Tokyo metropolitan road trees, 23 wards

[東京都建設局, 街路樹（都道：23区）](https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029) covers surveyed roads in Tokyo’s 23 special wards in Japanese fiscal years 2020–23. The file includes medium and tall plantings, shrubs, mixed labels and possible duplicate records. Tama has separate selections for [Hachiōji](hachioji.md) and [Machida](machida.md). It has different fields, seven implausible longitudes and some positions shared with the ward file.

Tree Atlas selects and formats data from the Tokyo Metropolitan Government, Bureau of Construction, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja). See [Tokyo Open Data terms](https://portal.data.metro.tokyo.lg.jp/terms/) and [NOTICE](../../NOTICE) for credit and changes.

## Records and measurements

The [CSV](https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_gairoju.csv) retrieved 26 December 2026 has 144,183 rows, 142,229 distinct full rows and 142,104 distinct coordinate pairs. All rows are searchable. Each of the 4,151 rows sharing a position carries a warning. A six-digit, one-based row number identifies a record only within this release. The 125 distinct values of 整理番号 refer to roads.

- Decode CP932 with a strict Shift_JIS decoder. Retain the Japanese plant label 樹種 as supplied. No scientific name, tree tag, status or individual observation date is assumed.
- Search locations by ward 行政区, route 路線名, familiar road name 通称道路名 where supplied, road class 種別 and number 整理番号.
- 樹高 and 枝張 give height and crown spread in metres. 幹周 gives trunk circumference in centimetres. Its measurement height is unspecified. Blanks stay unknown, including 52,031 crown and 54,447 circumference values.

## Coordinate check

The file labels longitude 経度 and latitude 緯度 explicitly in decimal degrees. Keep the published values unchanged. The source does not identify a datum or survey method. Treat alignment with the base map as approximate.

For an independent check, group each ward’s rows by zoom-16 Web Mercator tile. Choose the most populated tile per ward, breaking ties by first occurrence. Compare all 10,196 rows in those ward and tile pairs with the [Geospatial Information Authority of Japan’s road centre lines](https://cyberjapandata.gsi.go.jp/xyz/experimental_rdcl/16/58210/25811.geojson) on the same tile, substituting each tile’s X and Y in that URL. Use nearest distance to a segment with local scales of 90,400 and 111,000 metres per degree of longitude and latitude. Median distance was 9.5 m, with 10,119 rows within 30 m and all within 50 m. The dense sample checks broad alignment only. A nearby road may be unrelated to the record. No road geometries are distributed.

## Recheck

Run `node scripts/download-tokyo.ts` to validate the [catalogue](https://catalog.data.metro.tokyo.lg.jp/api/3/action/package_show?id=t000014d2000000029), licence, resource URL, raw checksum, row count and positions. The publisher does not supply a separate authoritative count. Review changed bytes and repeat the completeness and alignment checks before updating the checksum. On a catalogue without Tokyo, use `node scripts/prepare.ts --append tokyo-provenance.json`. Existing catalogues must retain prior releases and use the [refresh process](../operations.md).
