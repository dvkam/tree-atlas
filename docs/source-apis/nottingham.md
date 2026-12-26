# Nottingham council-maintained records

Only [Trees (NCC Maintained)](https://geoportal-nottmcitycouncil.opendata.arcgis.com/datasets/854f59402043403eabce650cc7ab1150/about) is used. Its [public item](https://www.arcgis.com/sharing/rest/content/items/854f59402043403eabce650cc7ab1150?f=json) expressly grants the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). The item URL, service and [FeatureServer layer 63](https://services.arcgis.com/yvqphKcf9bBSnjX1/arcgis/rest/services/Trees__NCC_Maintained_/FeatureServer/63?f=json) agree on the service item ID.

> Nottingham City Council. Contains OS data © Crown copyright and database right 2026.

The publisher’s credit template includes the database right in brackets. The credit above includes it and uses the year of the extract. Tree Atlas projects the points and adapts fields. The National Archives page returned HTTP 403 here. The licence text was checked through [SPDX](https://spdx.org/licenses/OGL-UK-3.0.html).

## Acquisition and interpretation

On 26 December 2026, counts and full object-ID sets before and after 23 serial pages agreed on all 45,810 records. The pages matched the expected ascending IDs and edit timestamps stayed unchanged. `OBJECTID` is for paging and `Tree_ID` is unique in this release. All rows have points, with 45,795 distinct pairs.

- British National Grid geometry (EPSG:27700) is converted to WGS84 with the seven-parameter OSGB36 transform (EPSG:1314). Allow several metres of uncertainty. The publisher’s `Lat` and `Long` fields appear reversed. Neither is used. The survey method is unspecified.
- Site and ward identify the area. Free-text `Location` and administrative fields are omitted. Creating a row does not date a survey. Stumps, dead trees, planting pits, replacement labels, groups and rejected sites remain records. Source labels and conflicting fields are retained in notes or status. A record does not establish a live tree.
- The publisher describes heights and spreads as rounded to 2 m and breast-height diameters as estimated to 10 cm. Preserve the reported precision. Spread equals twice the radius across the extract. Zero dimensions remain unknown. The UI flags 30 heights over 100 m as suspect. A 98 m crown gets a note. Diameters above 300 cm are retained in notes for review. No circumference is derived.

## Excluded service

The similarly named [Environment MapServer layer 42](https://maps164.nottinghamcity.gov.uk/server/rest/services/Core_services/Environment/MapServer/42?f=json) has different fields, extent and [restrictive viewing terms](https://maps.nottinghamcity.gov.uk/terms/). Its data are excluded. The [legacy national entry](https://www.data.gov.uk/dataset/803fcb71-f5f6-49ef-90f2-d4d071d02e6d/trees-points-ncc-maintained) supplies no authority to reuse layer 42.
