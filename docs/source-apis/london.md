# London

Reviewed 26 October 2026. The [GLA Public Realm Trees dataset](https://data.london.gov.uk/dataset/london-public-realm-trees-2r45m) supplies a combined downloadable inventory of about 199 MB. The reviewed export is the November 2025 compilation. Contributor coverage and observation dates differ. Missing coordinates do not exclude a record from search; every row in the current release has a position.

The acquisition contains **1,136,049 upstream rows**. Tree Atlas excludes **24,265 rows** whose `maintainer` is exactly `LB Camden`, leaving **1,111,784 rows**. The separate current [Camden inventory](camden.md) replaces that contributor. This rule does not match individual trees. Other contributors can still overlap. Do not merge nearby points or identical species names as presumed duplicates.

`uniqueid` is a GLA mapping identifier, not a borough asset ID. Preserve `maintainer` and borough information. `girth_dbh` combines source measurement descriptions. Do not convert it into one circumference or diameter field. Height and canopy fields can contain units, ranges and non-numeric categories.

The source uses [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Credit the Greater London Authority and contributing public bodies. Retain the source date and describe the Camden exclusion.

## Refresh

Run `node --max-old-space-size=6144 scripts/download-uk-sources.mjs` for London, Camden, Edinburgh and Belfast. The [UK downloader](../../scripts/download-uk-sources.mjs) writes raw inventories and request checksums under ignored `data/raw/`, and `uk-provenance.json` with source URLs, licences, counts, coordinate coverage, exclusions and date meaning. It retains the original London input in `data/raw/london-original.csv` with its checksum, upstream count and excluded count. Remove or rename that cache before requesting a fresh export; a cached import is not a new survey date. Small real examples for the importer tests are in `tests/fixtures/uk-sources.json`.

Record completeness means all rows returned by the selected publisher export. It does not mean every tree in London is included. Public access and permission to redistribute are separate checks for every UK source.
