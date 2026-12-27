# Machida metropolitan roads · 町田市

[東京都建設局, 街路樹（都道：多摩地域）](https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029) assigns Machida to FY2024. The [UTF-8 CSV](https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_tama_gairoju.csv) retrieved 27 December 2026 covers the wider Tama area. Use [MLIT’s January 2026 administrative polygon](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html) for code 13209 to select points within Machida.

The polygon contained 5,363 records. The inner buffer removed 65. All 5,298 retained positions are distinct. These are metropolitan road plantings including 4,405 高木 and 893 中木, which may include shrubs. The survey does not cover every street or park. Machida shares no selected position with Hachiōji or the 23-ward release.

## Reading the rows

ID `000264` gives ケヤキ on 鶴川街道 at 139.4835° E, 35.58461644° N. IDs are the one-based rows of the whole CSV excluding its header, zero-padded to six digits and scoped to the release. Search `name`, municipality, `route_name`, `route_nickname`, `route_type` and road number `route`. One 不明 label is unidentified. There are 32 other distinct plant labels, including 1,816 entries for トウカエデ.

The [API specification](https://spec.api.metro.tokyo.lg.jp/spec/t000014d2000000029-6cc166850be3001e81d59b14115c11a4-0) gives no confirmed units for `height`, `perimeter` or `width`. They remain unknown, as do individual dates, scientific labels and status. Tree longitude and latitude are in degrees with the datum unspecified. See [position checks](../expansion/asia.md#metropolitan-roads-in-japan) and the [adapter](../../scripts/asia/tama.py).

Both the Tokyo Metropolitan Government and MLIT datasets are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja). Retain the adaptation and source credits in [NOTICE](../../NOTICE) and follow [Tokyo's terms](https://portal.data.metro.tokyo.lg.jp/terms/).
