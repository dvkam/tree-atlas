# Taoyuan protected trees · 桃園市

[桃園市政府農業局, 桃園市受保護樹木資料](https://data.gov.tw/dataset/26129) lists protected trees across 13 districts. The [metadata](https://data.gov.tw/api/v2/rest/dataset/26129) gives coverage from 1 January 2018 to 31 December 2024. The resource label includes 2025. Neither date is assigned to individual trees.

The [UTF-8 CSV](https://opendata.tycg.gov.tw/api/dataset/25bbcd34-16a8-4c4e-a341-4666cd0db5b4/resource/64ead2ac-24d0-48b5-8c4d-8ea4deec0baf/download) retrieved 27 December 2026 contains 595 rows. Trimming surrounding spaces on two 樹木編號 preserves 595 unique tree numbers, used for tags and release-scoped IDs. District labels derive from 區域 with the 區 suffix checked against the number. For example, 八德區001 gives 茄苳 in 八德區. The 47 trimmed plant labels come from 樹種. No scientific name is inferred. Addresses are excluded. Sites can be private or restricted.

## Position and dimensions

GPS經度 and GPS緯度 give longitude and latitude in degrees. The source does not name a datum. All 595 points lie within the mapped Taoyuan area and occupy 577 distinct positions. The atlas keeps co-located records separately. Height 樹高_公尺, breast-height diameter 胸高直徑_公尺 and circumference 胸高樹圍_公尺 are in metres. Tree 觀音區067 has a smaller reported circumference than diameter. Both figures are preserved with a warning.

## Terms

[Open Government Data License 1.0](https://data.gov.tw/license). Retain the publisher, year, release name, version and notice in [NOTICE](../../NOTICE). The version label uses the retrieval year, dataset number and CSV hash prefix. The [independent boundary comparison](https://www.geoboundaries.org/api/current/gbOpen/TWN/ADM1/) used © OpenStreetMap contributors via Wambacher and geoBoundaries under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). No boundary geometry is distributed. See the [adapter](../../scripts/asia/taiwan.py) and [refresh checks](../expansion/asia.md).
