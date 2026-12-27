# Review of the community tree samples

## How to apply the checks

Use the supplied `roster.json` as a directory. The first run covers unserved capitals and administrative seats. The next run adds other large cities. A point in a sample supports the phrase “mapped near” the reference point. It gives no evidence that a city agency counted the specimen, and a circle can cross a jurisdiction. The catalogue should prefer a suitable inventory when one exists. Keep alternative samples separate to avoid counting the same tree twice.

The research workspace retains the compact OpenStreetMap extracts and empty search receipts. The published database contains eligible rows only. Two filters in the research workspace use `targetId` and `node`. The published samples preserve those decisions in the individual review records.

- `exclusions.json` records questionable map entries and location checks. Examples include an empty planting pit, labels describing a group or a trail endpoint, a wildlife roost and an explicitly dead tree. These removals are conservative publication decisions. They do not adjudicate the original map.
- `sensitivity.json` is separate. A match means a supplied scientific label corresponds to a taxon carrying a [Wikidata P141](https://www.wikidata.org/wiki/Property:P141) endangered or critically endangered flag at screening time. The lookup used the first binomial in the contributor’s species or genus field and exact Wikidata P225 matching. A global conservation designation need not indicate local risk, particularly for a planted street tree outside its native range. Omit these matching records as a precaution. Unlabelled, ambiguous and misspelled trees cannot be comprehensively screened. No claim is made about the status of unmatched trees. The species crosswalk in `wikidata/species.json` is CC0 data from Wikidata. It contains queried labels, matched item identifiers and their reported conservation flags. An empty list means no conservation flag was resolved.
- `capitals-coverage.csv` and `all-coverage.csv` report the primary stages before any replacement by a later official source. `snapshotRows` is the result after automatic safety and duplicate checks. Subtract `manualExclusions` and `sensitivity` to obtain `afterReview`. Distances marked “before review” describe the source archive.
- If an additional area was searched, keep its `followup/` receipts and omissions separate. Do not combine concentric search results or count observations as independent trees.

## Geographic checks

The reference point may be a population-weighted centroid or a selected place point. For settlements close to each other, the query planner reduces the radius before requesting data. All coordinates remain in WGS84. The source measures spherical distances. An independent haversine check using a 6,371 km sphere permits 0.1% plus one metre to accommodate small differences at the circle edge. Exact IDs and coordinate pairs are checked globally. The file names identify the search centre only.

Two geographic checks directly affected row selection.

- **Putrajaya.** All 27 positions in the initial 5 km circle fall in Selangor. The larger 8 km search returned 199 positions, with none inside the federal territory. The centre itself falls in Putrajaya. The check used the full 2017 [geoBoundaries MYS-ADM1-15666254 snapshot](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/MYS/ADM1/geoBoundaries-MYS-ADM1.geojson) from OpenStreetMap contributors via Wambacher, ODbL 1.0, SHA-256 `39d49890fe8999e7b8a84cce8e5383b3bc100279655d0260b4a8b562d28c33c1`. No boundary geometry is supplied with the publication.
- **Ramallah.** A geographic screen placed one node in the neighbouring Jerusalem district. Two other positions were in Ramallah and Al Bireh. The check used Open Data Watch via [geoBoundaries PSE ADM2](https://www.geoboundaries.org/api/current/gbOpen/PSE/ADM2/), 2017, CC BY 4.0. No boundary or political status is inferred from this screen.

Two isolated map labels in the high Arctic and on Tristan da Cunha warrant local confirmation. Longyearbyen had one unlabelled tree node with no supporting detail. The sole record near Edinburgh of the Seven Seas was labelled “Old Christmas Tree” inland from the settlement. Both are withheld pending evidence about what the point represents.

## Separate observation review

Separately reviewed observation files belong only to the local observation study, independent of the ODbL samples. A record describes a human observation of a tree species with public coordinates. It does not establish a trunk position, current tree condition, municipality, public access or number of living trees. The source may have recorded the observer’s location. Do not infer access to volcanic exclusion zones or restricted sites.

Empty circles were checked against relevant public inventory leads, a Wikidata tree-entity screen and precise public plant observations. ArcGIS catalogue titles and other community search results were leads only. No absence of records on a portal proves absence of trees or absence of a local inventory.

For eligible observations, the screening source was [iNaturalist Research-grade Observations via GBIF](https://doi.org/10.15468/ab3s5x). The GBIF dataset-level record has a noncommercial attribution licence. No extract of that database is offered for reuse. Distributable fields come directly from the individual iNaturalist observations and their own verified CC0 licences. Retain the source links, observation year and stated uncertainty. No image, observer identity or user comment is included.

The observations were selected using the following checks.

1. Require an accepted plant species, a positive human observation, a GBIF least-concern flag, 1–10 m reported uncertainty and no withheld or generalized position. Keep the error circle within the stated query radius. Screen at most 80 recent eligible records at a location.
2. Review a tree species manually. Check the current iNaturalist source for public, unobscured, research-grade, CC0 metadata, an active species with no threat flag, agreement between at least two current species identifications and no current dissent. Require the two reported coordinates to agree within one metre. The two services represent the same original observation.
3. Keep at most one reviewed observation per target, separated from any official or community tree records. One observation near Victoria, Seychelles, is in neighbouring Beau Vallon. Keep it explicitly separate from Victoria city counts.

Individual source checks are documented in the observation JSON. If the source record or licence changes, review the decision before reuse.
