# Hyderabad area survey · హైదరాబాద్

Vaishnav R D and Tampal F (2025), [Hyderabad Annual Tree Biodiversity Survey – 2024](https://doi.org/10.15468/6z2par), version 1.2, WWF-India. The [GBIF registry](https://api.gbif.org/v1/dataset/a9c678ab-e764-4f40-aadf-d605ce122ceb) and [Asia IPT archive](https://cloud.gbif.org/asia/archive.do?r=wwf-india-hat-biodiversity-survey-2024&v=1.2) agree on CC BY 4.0 and the versioned package ID. A citation embedded in the archive still mentions a training server and version 1.0. The atlas uses the production GBIF citation.

## Which observations are included

The 10 February 2024 survey covered transects across the Hyderabad area. Of the 967 records in `occurrence.txt`, 753 report one plant present and 214 report animals. Only the plants are included. Each has a distinct `occurrenceID`, used in full and scoped to the release. Its constant `202401` segment is unrelated to the event number. The plant records cover 34 distinct `eventID` values. Of these observations 619 supply one of 119 scientific names and 134 identify only kingdom Plantae. No common names, street addresses, observer details or associated animal fields are used.

## Positions

The publisher assigns every plant to Hyderabad. Fourteen of 422 comparatively precise or ungraded positions fall outside a [2018 Greater Hyderabad polygon](https://github.com/datameet/Municipal_Spatial_Data/blob/9b4d1c2ece54cdeb6f5e8bad9ccad7844f783b17/Hyderabad/ghmc-area.geojson). The sample follows the publisher's survey area, including outlying sites. This diagnostic used © OpenStreetMap contributors, relation 7868535 via DataMeet, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). No map geometry was copied to the release.

Use WGS84 `decimalLongitude` and `decimalLatitude`. Require nonblank `coordinateUncertaintyInMeters` of at most 100 m for a marker. Of 355 unlocated records, 322 share the city-centre coordinate (78.4772439, 17.406498) with 31,249.72503 m uncertainty, nine have uncertainties of 195–899 m and 24 omit uncertainty. All remain searchable. The 398 displayed points occupy 383 positions. The uncertainty value appears on each located record.

## Terms and checks

Downloaded 27 December 2026. The atlas selected fields and observations under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [NOTICE](../../NOTICE), the [adapter](../../scripts/asia/india.py) and [acquisition checks](../expansion/asia.md).
