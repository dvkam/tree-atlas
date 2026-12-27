# Ottawa–Gatineau · National Capital Commission

The [National Capital Commission’s selection of remarkable trees](https://www.arcgis.com/home/item.html?id=c60634aad7e84314a4a0431a885474ed) accompanies a publication released in September 2020. The [point layer](https://services2.arcgis.com/WLyMuW006nKOfa5Z/arcgis/rest/services/Remarkable_Trees_view2/FeatureServer/0) returned 166 entries at 166 separate positions on 27 December 2026. These cover the capital region in Ontario and Quebec, including Gatineau Park and the arboretum at the Central Experimental Farm.

## Reading the rows

- The [adapter](../../scripts/civic/arcgis.py) requests WGS 84 point coordinates and verifies the total and the complete `OBJECTID` set before and after the query. The IDs are valid within this release only.
- Search English or French common names, the scientific label or the publisher’s sector code. For example, `1` is a northern catalpa in sector `CORE`. There are 110 distinct scientific labels.
- Only factual identification, sector and location fields are used. Descriptions, image links and icons are excluded. The publication date gives no observation or planting date.

Contains information licensed under the [Open Government Licence – Canada, version 2.0](https://open.canada.ca/en/open-government-licence-canada). Keep the National Capital Commission credit in [NOTICE](../../NOTICE).
