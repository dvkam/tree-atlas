# Pereira municipal inventory

Alcaldía de Pereira, Risaralda publishes [Inventario de Arboles Georeferenciado Pereira](https://www.datos.gov.co/d/re2w-tnph). Tree Atlas selected and formatted fields. The separate adapted inventory is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep the source credit, link, licence and description of changes. Share-alike applies to adaptations of this inventory.

## Acquisition and identity

On 27 December 2026 the [downloader](../../scripts/download-south-america.ts) checked the [official view](https://www.datos.gov.co/api/views/re2w-tnph.json), publisher and grant. View revisions and [SoQL counts](https://www.datos.gov.co/resource/re2w-tnph.json) before and after paging agreed. The two pages contained 25,000 and 20,308 records. All 45,308 `n_del_individuo_en_el` values increased strictly. They identify individuals within this release.

- `coordenadas_del_arbol` is a single latitude, longitude string in decimal degrees. The importer reverses the order and checks each location. IDs 45124 and 45133 carry `0.000000, 0.000000` and remain searchable without points. An independent SoQL count excludes the same placeholder. The 45,306 mapped records have 45,009 distinct positions. Datum and accuracy are unknown.
- `fecha_de_captura_de_la` supplies day/month/year capture dates for 45,307 rows from 1 January to 31 December 2025. ID 2391 has no date. The portal update time is separate.
- `nombre_comun_del_arbol` supplies common names only. The 1,270 `Muerto en pie` labels indicate standing dead trees. The meaning of 1,915 `Fantasma` labels is uncertain. Both labels remain searchable outside species suggestions. ID 38703 lacks a name. The 42,122 other common names retain the publisher’s spelling. The atlas omits free-text reference points and photo links and makes no inference about present condition.
