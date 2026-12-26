# Vejle municipal trees

Vejle Kommune publishes [Parkdrift - træer](https://www.opendata.dk/city-of-vejle/parkdrift-traeer) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [Danish catalogue](https://admin.opendata.dk/api/3/action/package_show?id=d0289a7e-3827-478f-8ede-e7cdda3b7fb1) links the [Parkpleje traeer point layer](https://kortservice.vejle.dk/gis/rest/services/OPENDATA/Vejle/MapServer/30?f=json). It covers shaped and free-growing trees maintained by Vejle Kommune’s Vej & Park Drift across the municipality. The service transforms coordinates and Tree Atlas selects and adapts fields.

## Acquisition and checks

On 26 December 2026 the full layer returned **11,206 records**. [The downloader](../../scripts/download-europe.ts) checked each ordered `OBJECTID` against complete ID sets before and after the single page, with matching counts and layer metadata. The layer provides no edit timestamp. IDs are release-scoped. `DATANR` repeats and is omitted.

- The service transformed ETRS89 / UTM zone 32N coordinates to WGS84. All rows had positions, with 11,179 distinct pairs. Positioning method and accuracy are unspecified.
- `DanskNavn` and `BotaniskNavn` both mix Danish and botanical labels. Tree Atlas keeps the distinct source labels together as a display name, omitting “_andet” and “?”. There are 7,599 named records. These labels can contain planting stock descriptions and do not establish verified species identifications.
- `PlanteAar` gives 10,728 usable planting years. One value of 45 stays in a note and 477 values were absent. All `FaeldetAar` values were absent, leaving current status unknown. The registration dates do not establish observation dates. Free text, road notes and staff identifiers are excluded.
