# Wuhan old tree study

Lin Xie (2025), [Large old trees are refuges for avian frugivores under strong urbanisation pressures](https://doi.org/10.6084/m9.figshare.28650620.v2), Figshare, version 2. The [versioned DataCite record](https://api.datacite.org/dois/10.6084/m9.figshare.28650620.v2) explicitly lists [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [Figshare version endpoint](https://api.figshare.com/v2/articles/28650620/versions/2) lists the files and has a null licence field. Tree Atlas adapted the tree sheet, averaged crown widths and withheld two conflicting positions.

This is a research sample of 30 old trees selected for a bird study across an urbanisation gradient. Each species contributes ten trees. Neither citywide abundance nor species frequencies can be inferred from this sample.

## Import

Use Python 3.10+ and the standard library. Run `python3 scripts/download-wuhan.py`. The importer checks rights, DOI, file URLs and the reviewed SHA-256 digests before reading [data.xlsx](https://ndownloader.figshare.com/files/53179997) and producing `data/raw/wuhan-provenance.json`. It never executes the [author’s analysis code](https://ndownloader.figshare.com/files/53180048). The study is version-pinned. A changed workbook needs a new review. For initial inclusion only, run `node scripts/prepare.ts --append wuhan-provenance.json` against a catalogue without Wuhan.

- The workbook’s `Data_Tree` sheet has 30 populated data rows plus formatting that extends to row 1,048,100. `ID_tree` gives unique release-scoped references. No personal observer details or bird records are included.
- The Chinese names 朴树, 樟树 and 柞木 and their scientific labels are from the authors. District and site strings stay in Chinese. Bird observation dates do not date the tree measurements.
- Height is in metres. Diameter at 1.3 m is in centimetres. No circumference is inferred. Crown diameter is the arithmetic mean of the two measured widths in metres, as in line 225 of the analysis. Both original values are shown in the record notes. Age is the published label. No planting year or condition is inferred.

## Position review

Lines 129 and 445 of the author’s analysis specify WGS84 (EPSG:4326) and use longitude then latitude. All 30 pairs are distinct and in the reported study extent. No coordinate shifts were applied. On 26 December 2026, 15 site names could be compared with corresponding landmarks on [OpenStreetMap](https://www.openstreetmap.org/copyright). Distances below are approximate, measured to the nearest mapped segment or gate using local scales of 96,200 m and 110,900 m per degree of longitude and latitude. Inside means the point fell within the referenced site polygon. This checks site agreement only.

| Study references                      | Landmark check                                                                                                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 42011100001                           | About 182 m outside [Central China Normal University](https://www.openstreetmap.org/way/779843664). Position withheld.                                                                   |
| 42011100019                           | About 133 m outside the [campus boundary](https://www.openstreetmap.org/way/110399859) and 530 m from the [main gate](https://www.openstreetmap.org/node/9442093347). Position withheld. |
| 42011100006                           | Inside [Central China Normal University](https://www.openstreetmap.org/way/779843664).                                                                                                   |
| 42010600094, 42010600097              | Within 21 m of [环山南路](https://www.openstreetmap.org/way/103938245).                                                                                                                  |
| 42010600068, 42010600066              | Within 48 m of [长江厅](https://www.openstreetmap.org/way/1479081150).                                                                                                                   |
| 42010600044, 42010600051, 42010600021 | Inside the [东湖宾馆 site](https://www.openstreetmap.org/way/1327143008).                                                                                                                |
| 42010600169, 42010600167              | Within 20 m of the [chapel](https://www.openstreetmap.org/way/1031650254) and inside the [昙华林 campus](https://www.openstreetmap.org/way/761465210), respectively.                     |
| 42010500013                           | Inside [龟山公园](https://www.openstreetmap.org/way/988991396).                                                                                                                          |
| 42010600085, 42010600082              | Inside the [primary school](https://www.openstreetmap.org/way/737191888) and [东中区](https://www.openstreetmap.org/way/772916038), respectively.                                        |

Both conflicting records remain searchable with their original coordinates in notes. Of the 28 mapped records, 13 passed the site check above and 15 retain unverified study positions marked low confidence. All positions are approximate. Landmark geometry is excluded from the release.
