# Tree Atlas urban community map samples

Each sample covers one circle around a reviewed urban reference point. A circle can intersect a neighbouring settlement. It does not represent an administrative boundary. A tree node is a contributor's assertion about an individual tree. No field visit, current condition, ownership, public access, abundance, canopy cover or municipal endorsement follows from its inclusion. An empty result means no eligible nodes were found in that circle on that snapshot.

## Provenance and reuse

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Selected and adapted by Tree Atlas from [Overpass](https://overpass-api.de/). The separately downloadable community tree database is offered under the [Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep visible credit, the licence link and access to the adapted database with public uses. See the [OSMF attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines). Keep the samples separate from municipal inventories.

The shared roster documents the origin of each search centre. Its inputs include United Nations, Department of Economic and Social Affairs, Population Division, [World Urbanization Prospects 2025](https://population.un.org/wup/) and selected [GeoNames](https://www.geonames.org/) place coordinates under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Retain the accompanying point crosswalk for exact selections and changes. Search centres are only query parameters. Every retained tree coordinate is that of an OpenStreetMap node.

## Review and verification

The [acquisition scripts and field definitions](acquisition/README.md) describe the checks on the primary and follow-up responses. For each published subset, `rows` contains the exact selection after review. The grouped exclusions include `individualReview` and the optional `review` object records the reason for each such omission. The download has the same number of rows as the corresponding release. The coordinate boxes in the directory cover the search windows, including for singletons. They are unsuitable for assigning jurisdiction or estimating citywide tree density.

## From the pinned database to the atlas

Run `python3 scripts/urban-studies/prepare.py data/raw` from the repository root to reproduce the GeoJSON inputs and database copies. Use the complete acquisition command for a catalogue refresh. Add `--only <inventory-id>` to inspect one location in an isolated output directory. In that case the provenance produced describes the selection only. Run `python3 -m unittest discover -s scripts/urban-studies` for offline checks.

The original database is available as gzip JSON in `data/community-maps/world`. Its uncompressed equivalent accompanies each release under `community.json`, with SHA-256 in the dataset descriptor. The atlas search index uses the contributor's reference, a single binomial-looking label, or a separately tagged genus with an explicit note. A local language label can supply a display name. The map name is a note about the specimen. These fields are unverified. Local tags and node versions remain available in the subset. Each study is separate from the civic inventories and the other databases in this collective catalogue.
