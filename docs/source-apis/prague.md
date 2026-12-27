# Prague protected trees

[Agentura ochrany přírody a krajiny ČR](https://data.nature.cz/ds/56) publishes Památné stromy under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Tree Atlas selected individual protected-tree points in Praha, requested WGS84 positions and adapted fields. The [27 December 2026 acquisition](../../public/data/releases/prague-db68c59a7904c25b/provenance.json) contains **195 individual records from 105 listings**. It excludes unlocated records, parent features and listings represented only as lines or polygons.

## Selection and checks

The [individual point layer](https://gis.nature.cz/arcgis/rest/services/PamatneStromy/PamatneStromy/MapServer/1) is national. The importer used a large rectangle in the native EPSG:5514 grid, eastings −770,000 to −710,000 and northings −1,075,000 to −1,020,000. ArcGIS reported 1,029 IDs and the same count before and after the ordered point query. A trial geographic rectangle gave inconsistent count and ID responses.

The importer checks each point against the [ČÚZK RÚIAN Obec boundary](https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/12) for municipality 554782, Praha. Both services supplied EPSG:4326. The atlas retains no boundary geometry. See the [ČÚZK spatial data terms](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-prostorovych-dat-CUZK.aspx) and [network service terms](https://cuzk.gov.cz/Predpisy/Podminky-poskytovani-prostor-dat-a-sitovych-sluzeb/Podminky-poskytovani-sitovych-sluzeb-CUZK.aspx). The credit in [NOTICE](../../NOTICE) identifies both sources.

An independent GDAL containment test using a different query rectangle produced exactly the same 195 IDs. Converting their native points with GDAL agreed with ArcGIS to within 0.06 m. This checks transformation consistency only. Survey accuracy remains unknown.

- `ID_ISOP` is the release key. `KOD` is the listing tag. `TYP` distinguishes 83 single trees, 57 members of avenues and 55 members of groups.
- Location combines Praha and the Czech listing name `NAZEV`. `DRUH` supplies 192 Czech names. Three are missing. No species are inferred from listing names.
- Planting dates, observation dates, measurements and current condition remain unknown.
