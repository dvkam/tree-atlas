# New York City forestry records

The NYC Department of Parks and Recreation publishes [Forestry Tree Points](https://data.cityofnewyork.us/Environment/Forestry-Tree-Points/hn5i-inap) through NYC Open Data. The [city’s FAQ](https://www.nyc.gov/opendata/get-started/FAQs) says “There are no restrictions on the use of Open Data.” The dataset has no separate licence in the [view metadata](https://data.cityofnewyork.us/api/views/hn5i-inap.json). Tree Atlas selects factual fields, separates name components and interprets structure, planting dates and diameter using the [Parks data dictionary](https://docs.google.com/spreadsheets/d/1yMfZgcsrvx9M0b3-ZdEQ3WCk2dFxgitCWytTrJSwEAs/edit). No city endorsement is implied.

## What the pins represent

The 26 December 2026 extract includes all 1,131,464 tree points. A planting space can host several successive trees. Every published longitude and latitude pair agreed exactly with the corresponding WKT planting-space point. There are 1,063,584 distinct pairs. This checks field agreement and axis order. The accuracy of the survey is unknown.

- Each `objectid` identifies one record within this release. Planting spaces and the separate 2015 census are excluded. Rows are never merged by location.
- All 900,802 “Full” records describe intact structures, regardless of health. “Retired” means the tree is no longer present (179,420 records). The 46,880 stumps, 1,722 uprooted stumps and 2,629 shafts retain their publisher labels. Eleven records lack a structure label.
- The paired scientific and common names in `genusspecies` are split at the publisher’s spaced dash. “Unknown - Unknown” and missing names stay blank. 1,093,319 records have names.
- DBH is measured in inches at 4.5 ft. For stumps and retired records it describes the earlier tree. Zero and absent values stay unknown. The same 300 cm upper review threshold used for Nottingham sends 28 readings to quality notes. No girth is inferred.
- Planting years come from `planteddate` alone. Eight out-of-range or future dates are retained in notes. Record creation and update timestamps do not date an inspection.

## Reacquisition

Run `node scripts/download-nyc.ts` at the repository root. It checks reuse terms, publisher and units. The initial download used 46 serial pages ordered by numeric ID. Page lengths, strictly increasing IDs, counts of distinct IDs and locations populated, and data and view revision timestamps are checked. The script writes the hashed feature collection and `data/raw/nyc-provenance.json`. To append to a catalogue without this inventory run `node scripts/prepare.ts --append nyc-provenance.json`. A changing live feed can result in a different release.
