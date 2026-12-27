# Taipei protected trees · 臺北市

[臺北市政府文化局, 臺北市受保護樹木](https://data.gov.tw/dataset/121274) covers protected trees, including some on private property. It is separate from the street-tree and park feeds. The [catalogue](https://data.gov.tw/api/v2/rest/dataset/121274) gives coverage from 1 September 2011 to 11 April 2023. It does not date individual observations.

The [UTF-8 CSV](https://data.taipei/api/dataset/d9d1140b-c2c3-405f-8dd1-7b87b00f6f53/resource/a7c2db0d-8b6e-42b2-bdcc-ae69a6797e1d/download) retrieved 27 December 2026 has 3,874 distinct 樹木編號. This is the displayed number and release-scoped key. Search 136 labels in 樹種名稱 and 136 scientific strings in 樹種學名. 地理位置名稱 gives a site category on 2,817 records. The atlas omits addresses, managers and the English column.

## Measurements and locations

The source gives breast-height diameter (樹胸徑寬度公尺) and circumference (樹胸圍長度公尺) in metres. The adapter flags 16 improbable pairs. Trees 847 and 621 retain the reported circumferences 227 m and 173 m with warnings. A possible centimetre error does not justify automatic conversion.

Longitude 經度 and latitude 緯度 are rounded decimal degrees. Datum is unspecified. All addresses begin with 臺北市. An independent [geoBoundaries comparison](https://www.geoboundaries.org/api/current/gbOpen/TWN/ADM1/) placed 4118, 4741 and 4745 within 0.0003° of the city line on the other side. The atlas keeps the city's points with a warning. Marker 4717 is withheld after the [water check](../expansion/asia.md#checking-for-implausible-water-positions). The other 3,873 points occupy 3,289 positions. Positions are approximate and imply no permission to enter.

## Terms

[Open Government Data License 1.0](https://data.gov.tw/license). Retain the publisher, year, release name, version and notice in [NOTICE](../../NOTICE). The version label uses the retrieval year, dataset number and CSV hash prefix. The boundary comparison used © OpenStreetMap contributors via Wambacher and geoBoundaries under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). It was a diagnostic only. No boundary geometry is distributed. See the [adapter](../../scripts/asia/taiwan.py) and [refresh checks](../expansion/asia.md#reproduce-the-acquisition).
