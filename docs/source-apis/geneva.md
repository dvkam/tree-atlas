# Geneva

## Interface and coverage

The [SITG isolated-tree dataset](https://sitg.ge.ch/donnees/sipv-ica-arbre-isole) (metadata and field definitions) covers isolated trees outside forests across the canton, not only the city. The importer uses its [ArcGIS FeatureServer layer](https://vector.sitg.ge.ch/arcgis/rest/services/SIPV_ICA_ARBRE_ISOLE/FeatureServer/0). The 26 October 2026 snapshot contains **240,827 records**, all with valid point geometry. Measured point extent: longitude 5.95954258–6.30976916, latitude 46.13054446–46.36400288. An imported record does not guarantee that a tree still exists.

The downloader obtains the full object-ID list without a spatial filter and cross-checks `returnCountOnly`. It requests batches of 300 IDs, with at most six concurrent requests. Every requested ID must appear exactly once. A transfer-limit response fails the batch: a direct query once returned `exceededTransferLimit=true` with fewer rows than requested, so response length alone does not prove completeness. The downloader repeats the full ID query at the end and compares the sets. This detects membership changes but is not an upstream snapshot. The service returned intermittent ArcGIS errors during validation; each request gets at most four attempts with bounded backoff, then the download fails.

## Field rules

- `ID_ARBRE` is the documented permanent identifier; the source warns against using `OBJECTID` permanently. The snapshot repeats ID `393253` twice and `395916` four times (`OBJECTID` 223758–223761), at different coordinates. Those six records use a composite key with `OBJECTID`, carry an identity warning, remain separate and have release-scoped identity. No proximity deduplication is done. No `ID_ARBRE` value was missing.
- `NOM_COMPLET` supplies the botanical name. `NO_INVENTAIRE` supplies the tag. `SITUATION` is a location category.
- `HAUTEUR_TOTALE` and `DIAMETRE_COURONNE` use metres. `CIRCONFERENCE_1M` uses centimetres.
- `DATE_PLANTATION` and `DATE_OBSERVATION` use epoch milliseconds. Negative values can represent valid historic dates. `DATE_PLANTATION_ESTIMEE = 1` marks an estimated planting date.
- `SOUCHE = Oui` marks a removed tree. `STATUT` describes survey or position status; it does not describe whether a tree is alive.
- The estimated planting timestamp of `ID_ARBRE` 384757 (`OBJECTID` 226999) resolves to year `202`. The planting year becomes unknown and a quality note preserves the source value. Do not assume 2002 or 2020.
- An observation date outside 1900–2100 becomes unknown, with the original timestamp in a quality note. No date is corrected. The 26 October snapshot has two: `ID_ARBRE` 392600 (`0202-11-08`) and 390745 (`0224-04-11`). Both were planted in 2024, so they are probably typing errors, but the intended year is not recorded. Releases before 15 December 2026 publish these dates unchanged.
- 96,605 records share the observation date 1976-06-06. It looks like a bulk import date rather than a survey, but it is plausible and remains published.

Historic positions can be approximate to about 25 metres; recent survey positions can be about one metre. Do not imply a uniform accuracy. The importer does not request the observer field `ID_ACTEUR`.

## Licence and implementation

The data is **SITG A — Accès libre**. The [SITG conditions](https://sitg.ge.ch/ressources/conditions-utilisation-donnees) permit public and commercial reuse when the source, the extraction date or frequency, and the processing are stated. The full attribution for the current release is:

> Données SITG / Ville de Genève, extracted 26 October 2026; normalization, no geographic filtering.

The app footer shows **Données SITG / Ville de Genève** with the retrieval date; the release provenance records the processing. Keep all three parts when the data is redistributed.

Acquisition: [download-sources.mjs](../../scripts/download-sources.mjs). Normalization and identity conflicts: [import.ts](../../src/import.ts). Tests: [import.test.ts](../../src/import.test.ts).
