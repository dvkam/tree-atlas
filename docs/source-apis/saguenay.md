# Saguenay

Ville de Saguenay publishes [Inventaire des arbres répertoriés](https://www.donneesquebec.ca/recherche/dataset/sag_inventaire-des-arbres-repertories) through Données Québec under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Tree Atlas selects fields and adapts labels. The city describes coverage of municipal rights-of-way and city land. The file also labels 3,439 records `privé`. A point does not establish access rights or maintenance responsibility.

## Acquisition and identity

On 27 December 2026 the [catalogue](https://www.donneesquebec.ca/recherche/api/3/action/package_show?id=sag_inventaire-des-arbres-repertories) identified the publisher, licence and MD5 of the [UTF-8 CSV](https://www.donneesquebec.ca/recherche/dataset/9d688a5e-1725-4b7e-ad68-21533d6cb36d/resource/e529b48b-b17d-46e7-aaf2-6e408a38b6e8/download/sag_inventairearbres.csv). The checksum matched. Both exact [DataStore totals](https://www.donneesquebec.ca/recherche/api/3/action/datastore_search?resource_id=e529b48b-b17d-46e7-aaf2-6e408a38b6e8&limit=1) agreed with **28,241 records**. All have coordinates, with 28,221 distinct positions.

The [city dictionary](https://www.donneesquebec.ca/recherche/dataset/9d688a5e-1725-4b7e-ad68-21533d6cb36d/resource/750c5217-c4ea-4d1a-a475-f03737dda0f7/download/sag_inventairearbres_meta.pdf) calls `id` unique. The CSV has 28,240 distinct values. Two records for `72659` share a point and a species but give different parks. Both remain searchable with a warning. The release keys are `72659:park:1` for PARC DES VETERANS and `72659:park:2` for PARC DE LA COULEE JOULE. They may describe one tree. Unreviewed collisions stop the import. All keys are release-scoped.

## Fields and limits

- Each longitude and latitude pair matches the WKT point exactly. Projecting it to NAD83 / MTM zone 7 agrees with the supplied grid within 1 cm. The adapter rejects differences of 2 m or more. This checks axis order and consistency, without estimating survey accuracy.
- Public records retain street and park names after screening for numbered addresses. Private records retain only sector, borough and property type. Civic numbers are excluded. Search also recognizes Jonquière, Chicoutimi and La Baie.
- French and Latin names remain as supplied, including genus-only labels. The 542 pairs marked `indéterminée` and `Indet. sp.` stay unnamed.
- The [provincial standard](https://www.donneesquebec.ca/normalisation-des-donnees/inventaire_des_arbres_repertories_v1/) defines `dhp` as trunk diameter at 1.4 m. Neither dictionary states a diameter unit. The 1,612 positive measurements display with the unit marked unspecified. No circumference is derived.
- The city reports `date_releve` from 19 July 2018 to 1 April 2026. All planting dates are blank. Current condition is unknown.
