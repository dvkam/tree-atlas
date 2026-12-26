# Beijing community map sample

**369 mapped tree records in four districts.** This is a sample of volunteer contributions. Fengtai supplies 242 of the selected points in a very small area. Absence of markers elsewhere says little about canopy, diversity or coverage.

## Source and reuse

© OpenStreetMap contributors. Selected and adapted by Tree Atlas from [Geofabrik’s Beijing extract of 25 December 2026](https://download.geofabrik.de/asia/china/beijing/beijing-261225.osm.pbf), retrieved 26 December. The [adapted database](../../data/community-maps/beijing.json) and corresponding release remain separately available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Retain [attribution](https://www.openstreetmap.org/copyright) and the offer of the adapted database with any public use. No affiliation or endorsement is implied.

## Selection and fields

Only individual WGS84 nodes tagged `natural=tree` inside the Dongcheng, Fengtai, Haidian and Chaoyang relations were considered. These four complete district polygons contained the species-labelled points from the central screening window. The city relation could not be reconstructed in this extract. The final selection uses each entire district. Of 1,952 tree nodes, 370 had a species label. Node 9907368439 names two species together and is excluded. All 369 retained IDs and positions are distinct. Nodes 9961790549 and 9961790550 are less than a metre apart and carry different labels. Both have a note.

Use the node ID within this release. The source subset retains each node version. The `species` tag supplies the scientific label, including original synonyms and spelling. The 25 `name` values are map labels, including individual tree names. The Chinese location is the containing district name. Map edit dates, measurements, condition and planting years are not interpreted as survey observations. The importer keeps original names without guessing translations. Search for 北京, 北京市 or Peking in the city shortcuts.

## Reproduction

Run `node scripts/download-chinastudy.ts` to validate the pinned subsets and regenerate both raw files. The [extractor](../../scripts/china-samples/rebuild.py) documents the two input checksums, OSM relation IDs, boundary and label checks. To verify the original selection, place the dated files `beijing-261225.osm.pbf` and `guangdong-261225.osm.pbf` in one directory and run `python3 scripts/china-samples/rebuild.py /path/to/files` with osmium 4.4.0 and shapely 2.2.0. It compares rebuilt extracts byte for byte. Geofabrik may rotate dated files. The normal refresh and site builds use the two included subsets and require neither package. Review changes in boundaries, node versions, duplicate positions and name conflicts before replacing either subset.
