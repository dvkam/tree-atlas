# Los Angeles County parkway inventory

**Only unincorporated areas are covered.** This inventory excludes the City of Los Angeles. County Public Works records sites along public roads, including medians and a partial list of vacant planting sites.

County of Los Angeles, Department of Public Works. 2026. [Road Maintenance Division Tree Inventory (Public View)](https://www.arcgis.com/home/item.html?id=90ca65f15f8242cb9467d1dd85afb327) [dataset]. County of Los Angeles, California, Enterprise GIS Repository. Accessed December 26, 2026.

The [item metadata](https://www.arcgis.com/sharing/rest/content/items/90ca65f15f8242cb9467d1dd85afb327?f=json) expressly references the [County Enterprise GIS terms](https://egis-lacounty.hub.arcgis.com/pages/terms-of-use). The [terms page content](https://www.arcgis.com/sharing/rest/content/items/799d631faeae4703949b0061cef7a611/data?f=json) grants copying, publication, distribution, adaptation, and personal and commercial use subject to those terms. The licence ends on breach and includes warranty, liability and indemnity provisions. No endorsement is implied. Tree Atlas selects fields, separates site labels from species names and retains the publisher’s inventory statuses.

## Scope and checks

The [public feature layer](https://services.arcgis.com/RmCCgQtiZLDCtblq/arcgis/rest/services/Public_Works_Road_Maintenance_Division_Tree_Inventory_%28Public_View%29/FeatureServer/0?f=json) yielded 196,623 sites in 99 serial pages. Counts, complete object-ID sets and edit timestamps matched before and after the download. Each page matched its expected IDs in ascending order. The service transformed NAD83 points to WGS84. All sites had a location, with 196,578 distinct longitude and latitude pairs. Survey precision is unspecified.

- The release uses `OBJECTID` within this snapshot. Forty-seven rows share a `CW_ASSETID` tag with another record. Each has a note. Street and community labels support searches without including house numbers.
- “Active” (166,817) and “Vacant” (29,806) are inventory statuses. Neither establishes health or removal. Another field indicates a stump or vacancy on 4,292 active records. These and vacancies retain any conflicting name labels in notes. No species is assigned on these records. The remaining records retain available names except for generic unknown or other-tree labels. In total 162,417 records have names.
- DBH, height and spread lack confirmed measurement units in this service. These dimensions stay unknown. Neither inspection dates nor planting years are inferred from edits.

Run `node scripts/download-lacounty.ts` at the repository root to obtain fresh data and `data/raw/lacounty-provenance.json`. To append to a catalogue without this inventory run `node scripts/prepare.ts --append lacounty-provenance.json`.

## City of Los Angeles remains separate

The County licence applies to its own data. The city’s [Street Trees Master](https://www.arcgis.com/sharing/rest/content/items/3e8ca44182b14586b493b5864040b446?f=json) and [Recreation and Parks](https://www.arcgis.com/sharing/rest/content/items/3ac3c0dc510a4581bb7f2c879f15ede5?f=json) items returned no reuse terms. Access to public queries alone did not establish rights to redistribute adapted copies. The [city portal terms](https://data.lacity.org/terms-of-use) concern data obtained through that portal. The [StreetsLA inventory page](https://streets.lacity.gov/resources/tree-inventory) directs readers to a separate vendor’s map.

The city’s [1990s inventory](https://data.lacity.org/api/views/vt5t-mscf.json) explicitly identifies CC0. Of 810,931 rows, only 545,395 passed even a broad [X/Y screen](https://data.lacity.org/resource/vt5t-mscf.json?$select=count%28%2A%29&$where=x%20between%20-119%20and%20-118%20and%20y%20between%2033%20and%2035). Sample `location_1` values invert latitude and longitude and X longitudes are coarse. This historical inventory is excluded.

## Community filter

On release `lacounty-d95bbc8e9486b331`, choose a community or submit `Community: WHITTIER` through the search field or `window.treeAtlas.actions.submitSearch`. The shared URL preserves the filter. It matches the final community field, including rows with only a community. All 117 named labels also occur with a street. The 1,662 unspecified rows are available in the full inventory. The filter describes publisher labels, not geographic polygon containment. Ordinary searches such as `WHITTIER` still match streets and other fields. Verify every label and count against the publisher before enabling this convention on another release.
