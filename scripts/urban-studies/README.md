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

A file in `samples/` is UTF-8 JSON with gzip compression. Its filename uses the shared target ID. Coordinates use longitude first in the archive and latitude first in the Overpass request. `retrievedAt` records UTC retrieval time. `timestamp` records the reported OSM database base time. Neither is a tree observation date. `source` is the exact live request URL. `sourceSha256` hashes the decoded response before any field reductions. The original response is discarded because it includes unrelated user metadata. A live request can change after any map edit.

`allTreeNodes` is the final circle count before exclusions. `excluded` records omitted node IDs grouped by reason. `columns` describes each entry of `rows`. A row contains `[node, version, lon, lat, species, genus, name, ref, local]`. The node ID is a decimal string. Missing individual text fields are null. The final object can contain language-qualified species or genus labels and common-name tags. Use an OSM node URL such as `https://www.openstreetmap.org/node/{node}/history/{version}` to inspect a specific source revision.

The extract archive is the build input. In the summary, `gzipSha256` hashes the file, `sha256` hashes the exact uncompressed JSON including its newline, and `sourceSha256` hashes the original service response as explained above. For verification, check the two local hashes against the supplied summary before importing. `audit.py` checks the archive against the roster, verifies any accompanying fetch receipts, and can write a fresh summary.

## Verification and optional refresh

Python 3.12 standard library only. Run these commands from the directory containing these scripts. Set the two path arguments to the supplied roster and archive root. The latter must contain the `samples/` directory. When `targets.json` is used, place its companion `supplement.json` alongside it to reproduce the full 745-target plan.

```sh
python3 -m unittest -v
python3 audit.py --roster ../scope/targets.json --dir . --summary checked.csv
```

No map service is contacted during verification. Keep the downloaded snapshot immutable. A future study may use a fresh directory, a reviewed roster and a specific target ID.

```sh
python3 acquire.py --roster ../scope/targets.json --dir next --ids wup2025-al-695
```

The acquisition script respects a minimum 20-second spacing between starts and applies request, point, storage and transfer ceilings. Run only one process. It skips existing samples. A file named `STOP` in the output directory pauses further starts. Review any failure before retrying. `--missing` selects unserved places for a deliberate batch refresh. The service is never required to browse the atlas. Read the [public Overpass usage guidance](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) before refreshing. Larger jobs need a local instance or suitable prebuilt extracts.

## From the pinned database to the atlas

Run `python3 scripts/urban-studies/prepare.py data/raw` from the repository root to reproduce the GeoJSON inputs and database copies. Use the complete acquisition command for a catalogue refresh. Add `--only <inventory-id>` to inspect one location in an isolated output directory. In that case the provenance produced describes the selection only. Run `python3 -m unittest discover -s scripts/urban-studies` for offline checks.

The original database is available as gzip JSON in `data/community-maps/world`. Its uncompressed equivalent accompanies each release under `community.json`, with SHA-256 in the dataset descriptor. The atlas search index uses the contributor's reference, a single binomial-looking label, or a separately tagged genus with an explicit note. A local language label can supply a display name. The map name is a note about the specimen. These fields are unverified. Local tags and node versions remain available in the subset. Each study is separate from the civic inventories and the other databases in this collective catalogue.
