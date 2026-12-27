# Melbourne · Urban Forest

[The City of Melbourne](https://data.melbourne.vic.gov.au/explore/dataset/trees-with-species-and-dimensions-urban-forest/information/) maintains the municipal street and park collection. On 27 December 2026 its [API catalogue](https://data.melbourne.vic.gov.au/api/explore/v2.1/catalog/datasets/trees-with-species-and-dimensions-urban-forest) listed 82,064 trees, including 48,262 in parks and 33,802 on streets. The source update is dated 22 September 2025. The municipality covers only part of metropolitan Melbourne.

## Reading the rows

- Search by precinct, street or park setting, common or scientific name and `com_id`. Each identifier occurred once in this release. For example, `1013381` is a Dutch elm in West Melbourne.
- The city describes its planting years from 2003 onwards as generally reliable. Earlier years can represent entry into the inventory. All 26,521 values of 1900 are therefore omitted. Age classes can reflect the date of entry. The 15 records marked `Planter box` have no age assigned. The diameter field lacks a verified unit and is omitted.
- The export contains 689 entries with damaged punctuation in names. Those strings are preserved with a warning. Five entries have neither a scientific nor a common name after removing unknown placeholders. Another 48 retain a scientific name and carry their generic common-name label (`-`, `various` or `N/A`) as a note.

The [adapter](../../scripts/civic/melbourne.py) requests one ID-ordered, semicolon-delimited UTF-8 CSV. Both catalogue counts matched the file and modification timestamps remained unchanged. Longitude and latitude are geographic degrees supplied by the city. All rows have points at 82,060 distinct positions.

The catalogue’s licence link specifies [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep the source and adaptation credit in [NOTICE](../../NOTICE).
