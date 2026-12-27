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

Two geographic checks directly affected row selection in the primary capital study.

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

## Large-city location checks

The larger-circle review uses the [Global Human Settlement Layer Urban Centre Database](https://doi.org/10.2905/jrc.05rdpr0), GHS-UCDB R2024A, 2025 geography, Pesaresi et al., European Commission, Joint Research Centre. © European Union 1995–2025. See Pesaresi et al. (2024), [Advances on the Global Human Settlement Layer by joint assessment of Earth Observation and population survey data](https://doi.org/10.1080/17538947.2024.2390454), _International Journal of Digital Earth_ 17(1). The [Esri Germany distribution](https://www.arcgis.com/home/item.html?id=eebee31ebfca4a19bb7718659dd76d26) credits the European Union and identifies [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The service returned urban polygons in WGS84 rounded to five decimal places. The comparison used centres with 500,000 or more people and selected additional named urban polygons for location checks only. The study roster still determines population eligibility. A matching name nearby was preferred, followed by the urban area containing the search centre. A conurbation can be named for another place. A city’s built-up area is distinct from its legal boundary, and a real park or outlying tree can lie beyond it. This check assesses whether a wider search is plausible. It does not assign legal jurisdiction or imply that the European Commission has endorsed any record. No polygons are redistributed with the tree data.

### Expanded searches

The companion `secondary-selection.csv` lists each separate follow-up search and the resulting decision. A held sample contributes zero published points. The `referenceId` for a GHSL match identifies its urban centre, while a county check uses a geoBoundaries shape ID. Except for previously reviewed locations where a named county-level city was independently confirmed, the wider city searches require an urban polygon match for every eligible position. A lone surviving position was held for further corroboration in this second pass. For Chattogram, the original 2 km search recovered seven tightly clustered records. Their close spacing warrants caution when interpreting the number of physical trees.

- In Ciudad Juárez, a 5 km search reached the international border. To retain a position it had to be inside both the Ciudad Juárez urban polygon and Chihuahua state, with more than 50 m clearance from the border. The independent check used the full 2020 [geoBoundaries MEX ADM1 geometry](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/MEX/ADM1/geoBoundaries-MEX-ADM1.geojson), Instituto Nacional de Estadística y Geografía (INEGI), via [HDX](https://data.humdata.org/dataset/mexican-administrative-level-0-country-1-estado-and-2-municipio-boundary-polygons), [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). SHA-256 `489f1590e188721a988e4157169aaf15266f8d165cf441caf709f0a3c3f78fdf`. This intentionally omits some urban parkland near the boundary.
- The additional circle in Johor Bahru crossed the strait. Only one of eight points passed both the urban polygon check and the simplified Johor state geometry from the Malaysia source cited above. This single position remains on hold.
- For Zhangjiagang, a small group of ten positions lies beyond the GHSL urban polygon. The centre and every point fall within the corresponding county-level city. The study treats the points as a sample of the outskirts. These location checks used the simplified 2017 [geoBoundaries CHN ADM2 geography](https://www.geoboundaries.org/api/current/gbOpen/CHN/ADM2/), National Administration of Surveying, Mapping and Geoinformation of China via Revolutionary GIS, [PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/), SHA-256 `56b2874b0a96ba76c75ca16699a6c9b2e40d5e4decb3971fcfa3604236a6cee5`. A separate singleton in the Yueqing area was held.
- All 81 Batam City positions and the reference point fall in Kota Batam. Only two positions also fall inside the GHSL urban polygon. The municipal check used simplified [geoBoundaries IDN ADM2](https://www.geoboundaries.org/api/current/gbOpen/IDN/ADM2/) geography for 2020, Badan Pusat Statistik (BPS - Statistics Indonesia), World Food Programme and OCHA ROAP, [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). SHA-256 `92607bbb231d3632fc55ab677d33fdd7f4e49fde1a11042f4ee625a848762717`.

These checks used geographic reference layers for quality control. The supplied tree locations preserve contributor coordinates. No reference polygons are distributed.

For Zhuzhou and Xianyang, outlying clusters were accepted using the same Chinese source after checking the reference point and every selected position in the same named city area. Shangrao and Jiangmen searches reached neighbouring districts beyond the urban screen and were held.

Two additional district checks used 2020 [geoBoundaries](https://www.geoboundaries.org/) simplified geometry under [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/).

- Both points in the Gazipur sample lie within Gazipur district and the larger Dhaka urban area. The check used [BGD ADM2](https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/) from Bangladesh Bureau of Statistics and OCHA ROAP, SHA-256 `76d6db8f9270590e55c3360dd2290fdf4ce6ca90916ea934028d0b3fd282bd94`.
- The Tembisa search returned 20 records. None passed both the Ekurhuleni municipality and wider Johannesburg urban polygon checks. This case was withheld. The check used [ZAF ADM2](https://www.geoboundaries.org/api/current/gbOpen/ZAF/ADM2/) from OCHA ROSEA and the South African Municipal Demarcation Board, SHA-256 `68b6a125a60fe052597332450ac17623e828514809021e48d5281fa30e7ac6f1`.

## Additional urban locations

The independent [gazetteer screen](additional-centres.csv) adds 98 place checks from [GeoNames](https://www.geonames.org/) (CC BY 4.0). Their population field lacks a uniform year and city definition. The size of an administrative unit can differ substantially from that of the named town. These checks do not certify another 98 million-person cities.

The GHS-UCDB R2024A cross-check found another 19 urban centres over a million in that geography. Porto already had an inventory. For the other 18, the reference point comes from a named GeoNames place inside the corresponding urban polygon. Keep the urban-centre estimate separate from the municipality and from WUP. GHSL source and attribution are given above.

[Decisions](additional-selection.csv) follow the same node and species screens. A single surviving point is held. A named urban centre in the GHSL-only group must contain the retained points. In the gazetteer group an urban match may encompass multiple municipalities. A missing polygon match is inconclusive. The map label names the nearby search centre in every case. The ledger records which positions fall inside the independent urban footprint before screening. No boundary geometry is included. Additional acquisitions use the primary adaptive query, with smaller fixed circles at close borders, notably 500 metres at Detroit.
