# Boston street and park records

Boston Parks and Recreation Department publishes [BPRD Trees](https://data.boston.gov/dataset/bprd-trees) through Analyze Boston under the [Open Data Commons PDDL](https://opendatacommons.org/licenses/pddl/1-0/). The [city catalogue](https://data.boston.gov/api/3/action/package_show?id=bprd-trees) links the [CSV](https://data.boston.gov/dataset/e4c76e72-dcf1-40a0-b426-97c52214a9fe/resource/995cd80f-2489-41bf-b16b-113dba4f2797/download/bprd_trees.csv) used here and describes its fields. Tree Atlas adapts selected fields. The accompanying ArcGIS layer serves as a count check only.

## Acquisition and checks

On 26 December 2026 both [layer counts](https://services.arcgis.com/sFnw0xNflSi8J0uh/arcgis/rest/services/BPRD_Trees/FeatureServer/0/query?where=1%3D1&returnCountOnly=true&f=json) matched **55,227 distinct IDs** in the CSV, with 55,220 distinct coordinate pairs. The catalogue's size field differed from the downloaded length. Its MD5 matched the exact file and all 323 common-name frequencies matched the grouped service response. Per-request SHA-256 values are in the release evidence.

- `id` identifies records within the release. All use the documented EPSG:4326 fields `x_longitude` and `y_latitude`. The WKT coordinates agreed within 0.000004° per axis. This checks internal agreement only.
- **3,194 site records** have an empty, scheduled, vacant or stump label in at least one species column. In 140 cases the botanical column marks an empty site beside a species in the common-name column. Six more have conflicting site categories. The atlas shows those conflicts in notes, keeps the site label searchable and suppresses species, planting year and breast-height diameter for site records. Five other records use `--` in both name fields. Current live status remains unknown.
- For other records, `dbh` is diameter at breast height (4.5 ft), in inches rounded to 0.1 in. Zero stays unknown and readings above 120 in would remain in notes. No circumference is derived. The year comes from `date_plant` when a planting season is available. The file supplies no inspection date.
- Park or street and neighborhood form the location label. A suffix indicates an assumed address, flagged in the details. Street numbers, suffix text and the publisher's unused site number stay out of the atlas.
