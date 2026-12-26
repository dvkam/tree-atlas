# Dún Laoghaire-Rathdown county trees

Dún Laoghaire-Rathdown County Council describes [Trees DLR 2019](https://data.gov.ie/dataset/trees-dlr-2019) as a **partial 2019 inventory**. The [national catalogue](https://data.gov.ie/api/3/action/package_show?id=trees-dlr-2019) gives the licence and the [Smart Dublin GeoJSON](https://data.smartdublin.ie/dataset/cae29cc2-9c43-4cde-871f-cd1c950d65d9/resource/00f5a03c-bb67-480a-947a-752fd2a4d507/download/trees-geojson.json). Contains Irish Public Sector Data licensed under a [Creative Commons Attribution 4.0 International (CC BY 4.0) licence](https://creativecommons.org/licenses/by/4.0/). Tree Atlas selects fields and adapts labels. The file was posted in 2025, which does not make it a survey of 2025 conditions.

This county is distinct from [South Dublin County](southdublin.md) and Dublin City. Avoid combining councils as a city total.

## Acquisition and checks

On 26 December 2026 all **16,235 records** had positions and distinct `Tree_code` values. [The importer](../../scripts/europe.ts) uses these codes within a release. It verifies sequential feature IDs and `FID` values. The [download](../../scripts/download-europe.ts) matched the catalogue size of 5,237,241 bytes.

For this snapshot the [companion Shapefile](https://data.smartdublin.ie/dataset/cae29cc2-9c43-4cde-871f-cd1c950d65d9/resource/5e7053fe-da68-425c-b3f4-aca6914a6383/download/trees-shp.zip) contained the same ordered tree codes. Converting its Irish Transverse Mercator points (EPSG:2157) to WGS84 agreed with the GeoJSON within 0.000000001° per axis on every row. The 16,233 distinct positions include coincident features. Agreement verifies coordinate interpretation only.

- `Common_nam` includes mixed plantings. The atlas retains 118 stumps, 40 vacant pits and eight “Unknown - Dead” entries as publisher statuses. None establishes a current live tree. Ten names are blank and twelve further entries are marked unknown.
- `Location` supplies area labels. The atlas excludes site names and free text about individual locations. Units and codes for the height, spread, trunk and age fields remain unverified. These fields, observation dates and planting years stay unknown.
