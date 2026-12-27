# Repentigny

Ville de Repentigny publishes [Arbres](https://www.donneesquebec.ca/recherche/dataset/vrep-arbres) through Données Québec under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Tree Atlas selects fields and adapts labels. The city combines field observations with street-level imagery. It excludes forest areas and trees invisible from public lots. The inventory includes 223,560 records marked `Terrain privé`. Published points do not establish public access.

## Acquisition and checks

On 27 December 2026 the [catalogue](https://www.donneesquebec.ca/recherche/api/3/action/package_show?id=vrep-arbres) identified the city, licence and MD5 of the [UTF-8 CSV](https://www.donneesquebec.ca/recherche/dataset/d65f10dd-9948-4b52-bc4c-b40261e2c593/resource/0ab4da5a-b470-4774-9f2a-4d9bb19763a5/download/arbres.csv). The checksum matched. Exact [DataStore totals](https://www.donneesquebec.ca/recherche/api/3/action/datastore_search?resource_id=0ab4da5a-b470-4774-9f2a-4d9bb19763a5&limit=1) before and after the transfer agreed with **260,932 distinct IDs**. Each key is valid within this release.

All records have WGS84 positions, with 259,140 distinct pairs. Each published longitude and latitude projects to within 2 m of `Coord_X` and `Coord_Y` using NAD83 / MTM zone 8. This checks axis order and consistency. Five-decimal geographic coordinates and overlapping points limit precision.

## Fields and limits

- The adapter retains the French land category. It excludes civic numbers and shows street names only on `Terrain municipal` records. There are 28,990 such street labels.
- `ETAT` distinguishes 247,225 intact records (`Entier`), 12,307 missing trees (`Disparu`) and 1,400 stumps (`Souche`). Only intact records are marked existing at the recorded date. Other labels remain searchable. Their former species and dimensions are excluded.
- Only 52,821 records retain a French or scientific name. Blank names, generic `Arbre`, an isolated species epithet and leading `N/A` placeholders are omitted. A trailing `N/A` leaves the supplied genus or common name.
- The [provincial standard](https://www.donneesquebec.ca/normalisation-des-donnees/inventaire_des_arbres_repertories_v1/) defines `DHP` as diameter measured at 1.4 m. Its unit is unspecified. The atlas labels 54,096 positive values accordingly. Zero stays unknown.
- The reported `DATE_RELEVE` calendar date runs from 21 June 2017 to 27 November 2026. Large batches share timestamps, including 130,028 records dated 29 June 2026. These dates may reflect batch processing. All planting dates are blank.
