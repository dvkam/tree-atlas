# Tree Atlas urban community map samples

Each sample covers one circle around a reviewed urban reference point. A circle can intersect a neighbouring settlement. It does not represent an administrative boundary. A tree node is a contributor's assertion about an individual tree. No field visit, current condition, ownership, public access, abundance, canopy cover or municipal endorsement follows from its inclusion. An empty result means no eligible nodes were found in that circle on that snapshot.

## Provenance and reuse

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Selected and adapted by Tree Atlas from [Overpass](https://overpass-api.de/). The separately downloadable community tree database is offered under the [Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep visible credit, the licence link and access to the adapted database with public uses. See the [OSMF attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines). Keep the samples separate from municipal inventories.

The shared roster documents the origin of each search centre. Its inputs include United Nations, Department of Economic and Social Affairs, Population Division, [World Urbanization Prospects 2025](https://population.un.org/wup/) and selected [GeoNames](https://www.geonames.org/) place coordinates under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Retain the accompanying point crosswalk for exact selections and changes. Search centres are only query parameters. Every retained tree coordinate is that of an OpenStreetMap node.

## Selection

1. Start with capitals and seats lacking an existing direct release. Continue with other target cities. Exclude cities with an existing dataset and retain a public fallback for the restricted Los Angeles catalogue.
2. Query only nodes tagged `natural=tree`. The usual radius is 2,000 metres. When fewer than 25 nodes are found, try 5,000 metres where appropriate. Small jurisdictions, borders and nearby centres have tighter limits in `plan.py`. If counts exceed 5,000, reduce the radius and count again. No records are truncated to reach an arbitrary quota. The source query returns the complete node set for its last circle. Every attempted radius and count appears in `queries`.
3. Require a complete response, one version per node and a coordinate inside the circle allowing small spherical rounding differences. Exclude explicit lifecycle and private or restricted access flags. At an exactly duplicated coordinate, retain the first eligible numeric node ID. Distinct nearby coordinates may refer to a single physical tree. No proximity-based guess is made. Features tagged only as rows, forests, parks, gardens, stumps or planting sites are outside this selection.
4. Save only the node ID, node version, WGS84 longitude and latitude, and selected public tree labels. Remove contact-like strings, oversized text and unexpected reference formats. No editor identifiers, names, changesets, notes, photographs, addresses or source descriptions are retained as separate fields. Taxonomic labels can be partial, ambiguous or incorrect. A map name may describe an individual specimen. Do not treat a reference as proof of inclusion in any official register. Dimensions, observation dates, planting dates, age and health are unknown.

## Archive format

A file in `samples/` is UTF-8 JSON with gzip compression. Its filename uses the shared target ID. Coordinates use longitude first in the archive and latitude first in the Overpass request. `retrievedAt` records UTC retrieval time. `timestamp` records the reported time of the OSM database snapshot. Neither is a tree observation date. `source` is the exact live request URL. `sourceSha256` hashes the decoded response before any field reductions. The original response is discarded because it includes unrelated user metadata. A live request can change after any map edit.

`allTreeNodes` is the final circle count before exclusions. `excluded` records omitted node IDs grouped by reason. `columns` describes each entry of `rows`. A row contains `[node, version, lon, lat, species, genus, name, ref, local]`. The node ID is a decimal string. Missing individual text fields are null. The final object can contain language-qualified species or genus labels and common-name tags. Use an OSM node URL such as `https://www.openstreetmap.org/node/{node}/history/{version}` to inspect a specific source revision.

## Verify the published samples offline

Python 3.12 standard library only. Run these commands from this acquisition directory. The first command checks the study logic using synthetic local fixtures. The second verifies every published sample in `data/community-maps/world`. Both are offline.

```sh
python3 -m unittest -v
python3 audit_release.py
```

The public database contains the reviewed subset selected for that branch. Each published file has a compressed SHA-256 digest in its index. Its excluded node list includes individual review decisions. The supplied `receipts.csv` records the source snapshot time, retrieval time, query centre, initial and final radius, decoded response digest and counts. Each acquisition receipt describes one completed search, including any with zero results. An inclusion in this ledger does not imply publication. Some locations have an existing inventory, a later replacement or only unsuitable points.

In the ledger, `seen` is the number of source nodes in the last circle, `snapshotRows` is the count after automatic checks and `afterReview` is the remaining number after conservative publication review. See [review methods](REVIEW.md). Do not combine concentric primary and secondary samples. The raw responses and records withheld during review are not needed to reproduce the atlas. Use the parent directory’s `prepare.py` to rebuild from the published archive.

## Optional new study

A fresh study uses the supplied target directory’s `roster.json` or the two component files `targets.json` and `supplement.json` together. The roster includes the exact place origins. When `targets.json` is selected, the companion `supplement.json` in the same folder loads automatically.

```sh
python3 acquire.py --roster /path/to/roster.json --dir next --ids wup2025-al-695
python3 audit.py --roster /path/to/roster.json --dir next --summary checked.csv
```

`acquire.py` saves compact automatic extracts under the new directory’s `samples/`. `audit.py` checks those extracts before review. In its summary, `gzipSha256` hashes the file, `sha256` hashes the uncompressed JSON including its newline, and `sourceSha256` hashes the service response. A fresh request can produce different counts and digests. Preserve delivered releases unchanged.

For selected unresolved large cities, the second-stage study used a separate 8,000 m circle where spacing allowed. If widening returned more than 5,000 nodes but reducing to 1,000 m missed an existing smaller sample, a separate 2,000 m query recovered the original circle. Two shortlisted urban centres adjoining international borders instead used 5,000 m, followed by additional geographic checks. Use `--secondary 8000`, `--secondary 5000` or `--secondary 2000` with `--ids` and a separate output directory. Audit this directory with `audit.py --secondary`. Reassess geographic suitability and possible duplication before choosing a sample.

The acquisition script respects a minimum 20-second spacing between starts and applies request, point, storage and transfer ceilings. Run only one process. It skips existing samples. A file named `STOP` in the output directory pauses further starts. Review any failure before retrying. `--missing` selects unserved places for a deliberate batch refresh. The service is never required to browse the atlas. Read the [public Overpass usage guidance](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) before refreshing. Larger jobs need a local instance or suitable prebuilt extracts.
