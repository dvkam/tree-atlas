# Asian city inventories, December 2026

The 27 December acquisition adds **317,288 records in ten cities**. Of these, 316,928 have a point. The sources count different things, from managed planting sites to observed organisms. Counts do not measure canopy or tree density.

| Source                                   | Scope                               | Records |  Mapped |
| ---------------------------------------- | ----------------------------------- | ------: | ------: |
| [Seoul](../source-apis/seoul.md)         | City workbook, 27 managing units    | 287,636 | 287,635 |
| [Taipei](../source-apis/taipei.md)       | Protected trees                     |   3,874 |   3,873 |
| [Taoyuan](../source-apis/taoyuan.md)     | Protected trees                     |     595 |     595 |
| [Hachiōji](../source-apis/hachioji.md)   | Metropolitan roads, inner selection |  12,638 |  12,638 |
| [Machida](../source-apis/machida.md)     | Metropolitan roads, inner selection |   5,298 |   5,298 |
| [Hyderabad](../source-apis/hyderabad.md) | WWF-India survey area               |     753 |     398 |
| [Bengaluru](../source-apis/bengaluru.md) | SeasonWatch registrations           |   2,732 |   2,730 |
| [Chennai](../source-apis/chennai.md)     | SeasonWatch registrations           |     516 |     515 |
| [Mumbai](../source-apis/mumbai.md)       | SeasonWatch registrations           |   1,460 |   1,460 |
| [Pune](../source-apis/pune.md)           | SeasonWatch registrations           |   1,786 |   1,786 |

## Selecting city records

Seoul, Taipei and Taoyuan supply their own municipal registers. Hyderabad follows the study's definition of the area. Their boundaries are checks only. The Japan and SeasonWatch inputs span multiple cities, so the downloader tests every candidate point against a polygon. It rejects invalid, incomplete or empty boundaries, dissolves administrative units, then requires strict containment both in the union and in its inward buffer of 0.00025 degrees. The distance varies by latitude, roughly 22–28 m here. The strip reduces edge ambiguity and omits some genuine roadside points. Holes count as exterior. No candidate fell exactly on an outer or inner ring of the original unions.

### Municipal and study-area checks

The Seoul check used [427 administrative areas](../source-apis/seoul.md#geographic-and-rights-checks). None of the 287,635 positions landed exactly on the dissolved boundary. The 828 exterior points all lie within 0.0033° of it. Seoul manages the sites, so each flagged point stays in the inventory.

For Taipei and Taoyuan use the [2017 geoBoundaries snapshot](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/TWN/ADM1/geoBoundaries-TWN-ADM1.geojson) (TWN-ADM1-90331920), SHA-256 `72afd4336f7a03d885e36028ac644570e15290002e7f09fb8198212aaf089e25`. Match `shapeName` to `Taipei` or `Taoyuan`. Three Taipei points lie outside by less than 0.00023°. No Taoyuan points are outside.

Compare [Greater Hyderabad](../source-apis/hyderabad.md#positions), SHA-256 `30a7576e39a8d30138ebb2cecda542cdb407730c39f86607ae334aa031f65b2a`, against 422 less uncertain or ungraded points. Fourteen are outside by at most 0.0088°. The survey includes outlying sites. These checks use the same positions as the water screen below, before withholding markers. They do not establish current administrative limits.

### Metropolitan roads in Japan

[東京都建設局](https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029) lists a separate [Tama CSV](https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_tama_gairoju.csv) for FY2023–24. The strict UTF-8 read returned 83,875 rows, matching the [DataStore count](https://catalog.data.metro.tokyo.lg.jp/api/3/action/datastore_search?resource_id=033acc60-dd24-402a-9f98-67e7fbdd1ec8&limit=1). Seven longitude values resemble latitude. Data rows 9,284, 37,235, 67,492, 67,493, 71,670, 80,197 and 80,198 fall outside both polygons. They received no inferred position or city. No selected position matches the [23-ward file](../source-apis/tokyo.md) at the published precision.

The [MLIT administrative areas](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html) give one polygonal feature for each selected city. Read `N03-20260101_13.geojson` from the [Tokyo archive](https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_13_GML.zip) in GeoJSON longitude, latitude order. The boundaries use JGD2011, EPSG:6668. The trees have decimal degrees and no stated datum. The comparison assumes approximate alignment without adjusting coordinates. Both sources are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

### SeasonWatch in India

[SeasonWatch Citizen Scientist Network, Nature Conservation Foundation](https://doi.org/10.15468/kdtw96) publishes a [Darwin Core archive, version 1.8](https://cloud.gbif.org/asia/archive.do?r=seasonwatch-ncfindia&v=1.8), via GBIF under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Use `occurrence.txt`. The [metadata](https://api.gbif.org/v1/dataset/d85d848d-791e-4055-bda5-32c16619ab21) describes weekly and one-time observations. Each `occurrenceID` identifies a visit. `organismID` identifies a registration.

1. All 957,050 unique visits report one plant present in India with WGS84 coordinates. Group by `organismID`. The archive contains 240,067 registrations.
2. Exclude 242 registrations with conflicting names, locations or uncertainty and one malformed suffix `2e+05`. Never expand this into a guessed identifier. Keep only the 10 m stated uncertainty class, leaving 185,553 candidates. The other class is 110 m.
3. Apply the city filter above using GeoJSON CRS84. Reject cross-city duplicate registrations. Use the latest `eventDate` per registration. Omit observer identifiers, names and the phenology measurement table.
4. Keep every distinct registration at a shared point and flag the overlap. Different registrations can still describe one tree. The numeric atlas ID follows `urn:ncf:epe:seasonwatch:` in the source organism ID. Each ID is scoped to its release.

[DataMeet India](https://github.com/datameet/Municipal_Spatial_Data/tree/9b4d1c2ece54cdeb6f5e8bad9ccad7844f783b17) supplies the geographic checks. The four city-specific README files specify [CC BY-SA 2.5 India](https://creativecommons.org/licenses/by-sa/2.5/in/). The atlas uses the polygons for selection only. No ward names, boundaries or adapted geometry are redistributed. See each city page for vintage and credits.

## Checking for implausible water positions

A water pixel can be a riverbank or a classification error. To identify clear conflicts, sample the [ESA WorldCover 2021 v200](https://doi.org/10.5281/zenodo.7254221) land-cover class at the reported coordinate. Check the surrounding 5 × 5 pixels when the central cell is class 80 (permanent water). The four positions surrounded entirely by class 80 in that window are withheld, without relocating or deleting the records. The other central water hits had nearby non-water pixels. This check is independent of the live Copernicus canopy overlay.

| Source    | WorldCover tile | Points checked | Central water hits | Withheld for this check |
| --------- | --------------- | -------------: | -----------------: | ----------------------- |
| Seoul     | N36E126         |        287,635 |                172 | None                    |
| Taipei    | N24E120         |          3,874 |                  6 | 4717                    |
| Taoyuan   | N24E120         |            595 |                  2 | None                    |
| Hachiōji  | N33E138         |         12,638 |                 11 | None                    |
| Machida   | N33E138         |          5,298 |                  1 | None                    |
| Hyderabad | N15E078         |            422 |                  0 | None                    |
| Bengaluru | N12E075         |          2,732 |                  3 | 95086 and 197742        |
| Chennai   | N12E078         |            516 |                  6 | 199897                  |
| Mumbai    | N18E072         |          1,460 |                  2 | None                    |
| Pune      | N18E072         |          1,786 |                  0 | None                    |

Hyderabad's check skipped 331 points with over 100 m of uncertainty. It included 24 points whose uncertainty was missing. The atlas withholds those too. The screen does not establish a current shoreline, tree position or species. The raster predates some observations.

To repeat, substitute the tile code in [this GeoTIFF URL](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N18E072_Map.tif). Use the original first band at full resolution, 12,000 pixels per degree. Subtract the tile's western longitude from the reported longitude, and the reported latitude from its northern latitude. Multiply both differences by 12,000 and round down for the zero-based column and row. Do not resample. Rerun before accepting new source or boundary hashes. No raster is bundled. See [NOTICE](../../NOTICE) and the [WorldCover licence](https://esa-worldcover.org/en/data-access).

<details>
<summary>WorldCover verification windows and SHA-256 checksums</summary>

For each tile above, read the first band as unsigned bytes at full resolution. The checksum covers the uncompressed window, ordered west to east in rows from north to south. With GDAL use `GetRasterBand(1).ReadRaster(x, y, width, height)`. Offsets start at zero.

| City      | x, y, width, height      | SHA-256                                                            |
| --------- | ------------------------ | ------------------------------------------------------------------ |
| Seoul     | 9553, 15653, 4656, 3190  | `834119ca33c2bd61149ce97f677595ae022b5b2fe0840b3b6aba47102af38266` |
| Taipei    | 17543, 21964, 2385, 2282 | `af20e67357f901b52f2da572230ba434890f020e787699392b7944e3731c17f4` |
| Taoyuan   | 12300, 22792, 4188, 3626 | `5396b09ae3f59ed1b22b956c063317ef20688196fded5b86958b11adc9e35934` |
| Hachiōji  | 14989, 3469, 2109, 1335  | `256927a99cc471b0ac5462a4cbc6c0b3884d478990a1b71f60125872575ea623` |
| Machida   | 15432, 4526, 2389, 1351  | `a6d65fdc4cf5359c233bc64ee0a68347d4d05806f905875bc3d8f3785570e689` |
| Hyderabad | 3520, 5529, 3433, 2672   | `6cab5e9237a37297c790139e404e541b2d479ab4e7867a318d2d4353fd1a7f2c` |
| Bengaluru | 29777, 22349, 3291, 3303 | `643f3bd0463ef7360a1dc0cfac5f250a25511293e86633742c7b50ae5837c3de` |
| Chennai   | 25863, 22080, 1465, 3225 | `53604382f2036273b47c3de39c13d0df779ae8a976a8c9d34ea8b632058fb154` |
| Mumbai    | 9512, 20826, 2074, 4311  | `e0dbee569200ab879255a12ab5d79c7f10d599aaba2b34ddf87edc20bfd62e2d` |
| Pune      | 20894, 28974, 2624, 2035 | `8adc91a51b04a7caaeba4dc57a05b115757bed126099e205f0e2fbd115adc719` |

</details>

## Reproduce the acquisition

Use Python 3.12 with Shapely 2.2.0 in an isolated environment. The website and its usual TypeScript tests only need the checked-in releases.

```sh
python3 -m pip install 'shapely==2.2.0'
python3 -B -m unittest discover -s tests -p test_asia.py
python3 -B scripts/download-asia.py
pnpm exec vitest run tests/asia.test.ts tests/catalogue-attribution.test.ts
```

The [downloader](../../scripts/download-asia.py) verifies catalogue metadata and SHA-256 inputs before conversion. It writes `data/raw/asia-provenance.json` only after all ten finish. Keep old releases immutable. Follow the [refresh procedure](../operations.md) for a subsequent publication. A changed input requires fresh rights, count, field, boundary and position checks.
