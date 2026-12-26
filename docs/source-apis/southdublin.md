# South Dublin County Council tree survey

**Only 6,136 of the 68,218 records have positions.** All 62,082 others remain searchable. The mapped points cover only a small fraction of the inventory. They are unsuitable for estimating the countywide distribution of trees.

South Dublin County Council publishes [Tree Data Survey 2026 SDCC](https://data.smartdublin.ie/dataset/tree-data-survey-2026-sdcc1) from Arbortrack. The [ArcGIS item](https://www.arcgis.com/sharing/rest/content/items/af5db0cb62984fe8afea30e8b2389904?f=json) links the [point layer](https://services1.arcgis.com/PxbTDTskGHCe4sv6/arcgis/rest/services/Tree_Data_Survey_Oct_2022_SDCC/FeatureServer/0?f=json) and states the terms. Contains Irish Public Sector Data licensed under a [Creative Commons Attribution 4.0 International (CC BY 4.0) licence](https://creativecommons.org/licenses/by/4.0/). Tree Atlas selects and adapts fields.

This is a council asset register for South Dublin County. Dublin City Council has a different register. The [Dún Laoghaire-Rathdown survey](dunlaoghaire.md) covers a separate authority and year. The service URL still mentions 2022. The current item and layer identify the 2026 edition, without an observation date per record.

## Acquisition and checks

[The downloader](../../scripts/download-europe.ts) matched all 35 pages on 26 December 2026 to the sorted `OBJECTID` set. Counts, ID sets and edit metadata agreed before and after paging. There were 67,978 distinct `ID` tags for 68,218 release-scoped object IDs. All 406 rows with a shared tag have a note.

- EPSG:4326 point geometry yielded 6,100 distinct longitude/latitude pairs. A separate `Shape IS NULL` query matched the exact set of missing positions. No addresses were geocoded. The publisher does not state the positioning method.
- `Area` supplies seven area labels across 49,078 records. The street field can contain addresses or work notes and is excluded. Species was blank on 6,288 records and unidentified on another 299. Mixed plantings, hedgerows and shrubbery remain labelled separately from scientific names.
- Height and spread remain metre classes, including “Over 25m” for height and “Up to 3m” for spread. The atlas displays the latter as 0–3 m. `Age` is a life-stage description. The layer does not establish that stem diameter was measured at breast height. The atlas omits that field and derives no girth.
