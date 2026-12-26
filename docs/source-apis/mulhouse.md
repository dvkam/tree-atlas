# Mulhouse alignment trees

Ville de Mulhouse publishes [Caractéristiques des arbres d'alignements gérés par la Ville de Mulhouse](https://data.mulhouse-alsace.fr/explore/assets/68224_arbres_alignement/). The [catalogue](https://data.mulhouse-alsace.fr/api/explore/v2.1/catalog/datasets/68224_arbres_alignement) gives the source update date of 14 April 2026 and the [Licence Ouverte v2.0 (Etalab)](https://www.etalab.gouv.fr/wp-content/uploads/2017/04/ETALAB-Licence-Ouverte-v2.0.pdf). Tree Atlas selects fields and reduces planting dates to years.

Coverage follows municipal green-space management. Of the 32,780 records, 31,796 are labelled MULHOUSE. The remaining 984 are in Brunstatt-Didenheim, Illzach, Richwiller, Pulversheim, Sausheim and Wittenheim. All seven municipalities remain in the release.

## Acquisition and checks

[The downloader](../../scripts/download-europe.ts) matched all **32,780 distinct IDs** from the [GeoJSON](https://data.mulhouse-alsace.fr/api/explore/v2.1/catalog/datasets/68224_arbres_alignement/exports/geojson) to the catalogue count and [record totals](https://data.mulhouse-alsace.fr/api/explore/v2.1/catalog/datasets/68224_arbres_alignement/records?limit=0) before and after retrieval on 26 December 2026. Licence, publisher and processing dates were unchanged. `obj_ident` is the tree number, used within this release.

- All WGS84 point positions agreed with `geo_point_2d` to within 0.0000000001° per axis. The atlas retains all rows, including repeated positions, for 32,778 distinct pairs. The publisher does not document positional accuracy.
- `libelle_es` provides 31,368 labels, some abbreviated. The atlas preserves the supplied spelling. `nom_rue` and `com_nom` identify streets or sites and municipalities.
- `date_plant` is a planting date. Exactly 20,413 rows use 1900-01-01. The atlas flags this frequent date as a possible placeholder and leaves the year unknown. One other date was absent. The remaining 12,366 records supply planting years. The export has no dimensions, observation dates or condition data.
