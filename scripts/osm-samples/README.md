# OpenStreetMap sample review

This is a standalone adaptation of the acquisition receipt exporter. It works offline on local snapshots. It does not import trees into the application or download from Overpass. No snapshots ship here.

## How to describe a sample

Label it as mapped trees near a reviewed reference point, with the final radius and timestamp. Never infer ownership, access, condition or citywide abundance. Credit [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and separate the adapted [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) database from inventories with other terms. Follow the [attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines) and provide the applicable database or change files when distributing the work.

## Acquisition and review method

1. Query [Overpass](https://overpass-api.de/) for nodes tagged `natural=tree` near a reviewed place. In this experiment requests were serial with at least 20 seconds between starts. Check service usage limits before planning a new survey. Prefer a local extract for bulk processing.
2. Begin at 2 km. Where appropriate, widen sparse results below 25 nodes to 5 km. Reduce dense windows above 5,000 nodes. Tighten the limits near borders and neighbouring towns. Preserve the final window and all attempted radii separately.
3. Record the query, snapshot and retrieval times, SHA-256 of the decoded response, radii and counts. Keep node ID and version, position, species, genus and suitable local labels. Exclude editor information and unrelated tags.
4. Exclude restricted-access and explicit lifecycle records. For identical coordinates keep the first eligible numeric node ID. Verify distance, unique IDs, coordinate pairs and source counts. Check questionable labels and geographically ambiguous points manually.
5. Flag exact botanical names matching threatened species for review before distribution. A name match alone cannot confirm the species or establish safety. Unlabelled or misspelled trees still need review.
6. For selected unresolved places consider a separate follow-up to 8 km. Check the match against urban or administrative geography. Choose one window per place across passes. Adding nested windows double-counts trees.

## Export receipts

Run from the repository root with Python 3.10 or later.

```sh
python3 scripts/osm-samples/test_receipts.py
python3 scripts/osm-samples/receipts.py /path/to/primary receipts.csv --followup /path/to/secondary
```

Omit `--followup` for one pass. Each folder needs `samples/*.json.gz` and two JSON arrays, `exclusions.json` and `sensitivity.json`. Both arrays refer to the current pass. Each excluded record must occur exactly once across both arrays and provide a `targetId`. Use empty arrays for no exclusions.

Each gzip file holds one JSON object. The test fixture shows the expected fields. Coordinates in `center` are longitude then latitude. Radii are metres. The CSV exposes the centre, radii, counts, dates, source digest and place key. It omits the tree rows and review notes. Use only trusted inputs. Keep the output local until its metadata has been reviewed.

The exporter checks counts and missing or duplicate windows within a pass, and refuses to overwrite an existing file. It trusts the input hashes and exclusion ledger. The two passes remain separate in the CSV for comparison. Selection and deduplication between passes happen outside this tool.
