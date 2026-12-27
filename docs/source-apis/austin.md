# Austin · Public-tree surveys, 2013–20

[City of Austin Tree Inventory](https://data.austintexas.gov/d/wrik-xasw) combines public-tree surveys from 2013 through March 2020. Coverage is incomplete and the city warns that the same tree may be recorded more than once. On 27 December 2026 the service returned 62,274 records at 62,027 distinct positions.

## Reading the rows

- The city supplies common names only. For example, `row-nt29~7drm_3txt` is a live oak with a reported diameter of 20 inches at 4.5 feet above ground. Socrata’s `:id` identifies the row within this release.
- In the species column, 1,478 entries identify vacant sites, 986 identify stumps and one says `Dead`. These entries retain that description as a note. Plant names and dimensions are omitted for them. Unknown classifications also have no name. These include 406 entries beginning with `tbd`, which retain their source label in a note.
- The [adapter](../../scripts/civic/socrata.py) reads the published geographic `geometry` points. Two additional columns labelled `latitude` and `longtitude` sometimes contain projected values and are ignored. Points east of 97.5° W have a warning and remain at the original locations.

The adapter compares record counts, distinct IDs and data modification time before and after a single ordered request. The [dataset metadata](https://data.austintexas.gov/api/views/wrik-xasw.json) lists public domain. The [city’s terms](https://datahub.austintexas.gov/stories/s/ranj-cccq) request attribution. Keep the City of Austin and Urban Forest Program credit in [NOTICE](../../NOTICE).
