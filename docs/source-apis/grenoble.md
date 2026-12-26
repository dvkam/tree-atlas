# Grenoble trees

Ville de Grenoble publishes [Arbres de la Ville de Grenoble](https://www.data.gouv.fr/datasets/arbres-grenoble). The [national catalogue](https://www.data.gouv.fr/api/1/datasets/6580df0285028c86b575059e/) identifies the [city CSV](https://data.metropolegrenoble.fr/sites/default/files/dataset/761/24734-6258-4184-a964-1af2e4f68ce9/arbres_grenoble_epsg4326.csv) and [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). This release contains information from that database. Tree Atlas selects fields, reverses coordinate order and normalizes height classes. The adapted Grenoble database remains available under the same licence. Retain the source credit, licence and share-alike terms on redistribution.

The city export already includes both managers. There are 15,706 rows labelled Ville de Grenoble and 15,246 labelled Grenoble Alpes Métropole, plus 718 without a manager label. The separate metropolitan inventory overlaps and is excluded. In semi-natural woods only large specimens were individually mapped. The Bastille natural area is excluded.

## Acquisition and checks

On 26 December 2026 [the downloader](../../scripts/download-europe.ts) verified the UTF-8 CSV against the catalogue's byte count and SHA-1 fingerprint and recorded SHA-256. All **31,670 records** have distinct `elem_point_id` values used within this release. The atlas retains `code` as a separate tag.

- `geo_point_2d` supplies WGS84 latitude then longitude. Of the 31,670 records, 31,669 had distinct positions. Row 47620 has only a comma and remains searchable without a marker. The city cites topographic surveys and interpretation of orthophotos.
- Botanical labels use `genre_bota`, `espece` and `variete`. Missing or “inconnu” genera stay unknown. Isolated species or variety fragments are preserved in notes. `code_parent_desc` supplies the site name. The atlas excludes remarks and correspondence fields.
- `anneedeplantation` gives 29,526 planting years. The 24,452 height classes retain their metre limits. “Moins de 10 m” appears as 0–10 m with the upper limit explicitly excluded in a note. “Plus de 20 m” remains open-ended. No individual observation dates or current status are inferred.
