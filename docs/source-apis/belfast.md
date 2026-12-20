# Belfast

The [council open-data page](https://www.belfastcity.gov.uk/open-and-linked-data) links CSV and XML exports and grants Open Government Licence reuse. The downloader uses the CSV for inventory attributes and checks the companion XML for export-date evidence.

The reviewed CSV contains **56,521 rows**. The XML is an Excel XML workbook, not the `belfasttrees` schema described on the web page. Its creation timestamp is **24 February 2026 at 11:12:35 UTC**. This is a workbook export timestamp. It does not establish the CSV observation date, which remains unknown.

Use the CSV longitude and latitude. Keep every exported row. `TreeTag` often contains `NULL`; it cannot identify rows uniquely. Tree Atlas assigns release-scoped row IDs. They can change on refresh and do not establish persistent tree identity.

The CSV extent spans most of Ireland, so the map opens on the bounding box of the Belfast City Council district: OpenStreetMap relation 19414244 ("Belfast City District"), checked with Nominatim on 15 December 2026. The setting lives in `scripts/source-settings.ts`. The release `bounds` still cover every position. Twenty-eight rows have the same position, −10.863421, 51.218565, off the coast of County Kerry, about 500 km from Belfast. Preparation publishes them unchanged. Each gets a quality note, and `report.json` lists their row IDs and distances (489.2 km from the district box). The next most distant rows are about 39 km away, near Ballymena. They stay unflagged because council-managed sites can lie outside the city.

Height, spread and DBH remain source values until their units are verified. Plausible numbers are not evidence of units. The CSV provides more attributes than the XML.

Retain the credit **Belfast City Council** and the [Open Government Licence notice](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Reviewed 26 October 2026; new release on 15 December 2026 for the opening view. Acquisition: [download-uk-sources.mjs](../../scripts/download-uk-sources.mjs); refresh steps are on the [London page](london.md#refresh). Download both the CSV and the XML when checking dates.
