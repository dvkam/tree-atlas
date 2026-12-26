# Linz municipal tree register

Stadt Linz publishes [Baumkataster (Linz)](https://www.data.gv.at/datasets/f660cf3f-afa9-4816-aafb-0098a36ca57d). The [Austrian catalogue](https://www.data.gv.at/api/hub/search/datasets/f660cf3f-afa9-4816-aafb-0098a36ca57d) identifies the [current CSV](https://data.linz.gv.at/katalog/umwelt/baumkataster/Baumkataster.csv), its units and its [CC BY 4.0 licence](https://creativecommons.org/licenses/by/4.0/). Tree Atlas selects and adapts fields from that distribution. The register covers trees maintained by the city. The historical files and experimental Wikidata export are separate.

## Acquisition and checks

The 1 July 2026 export contained **27,004 records**, all with positions. Two downloads on 26 December 2026 had identical SHA-256 digests. [The downloader](../../scripts/download-europe.ts) parses UTF-8 semicolon-delimited records, checks the export date throughout and rejects a different second response. This checks file consistency. The catalogue supplies no independent count.

- `BaumNr` repeats across areas. Even `Flaeche` and `BaumNr` together repeat for 556-011 and 916-008. The atlas retains both pairs, labels the four affected rows and preserves leading zeros in tags. One record has no area number. The release ID for each record uses its one-based data row after the header.
- `lon` and `lat` supply WGS84 positions, including 27,002 distinct pairs. For this snapshot all positions agreed within approximately 0.71 m with a separate GDAL transformation of the integer `XPos` and `YPos` fields from EPSG:31255. This checks the coordinate interpretation. The collection method and accuracy remain unspecified.
- The atlas retains German names and botanical labels from `Gattung`, `Art` and `Sorte`. Fifteen entries marked “nicht bestimmt” have no species. Four hundred botanical labels have unmatched parentheses and a note about possible truncation. No expansion of incomplete names was attempted.
- Height and crown diameter use metres. Trunk circumference uses centimetres. Blank, zero and negative measurements remain unknown. The atlas retains unusually large positive values and flags dimensions above 50 m or 900 cm for review. The file has no observation dates or planting years.
