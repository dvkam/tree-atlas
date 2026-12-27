# San José de Mayo sidewalk census

Intendencia de San José publishes [Arbolado San José](https://catalogodatos.gub.uy/dataset/intendencia-san-jose-arbolado-san-jose). Of 13,354 departmental rows in [Censo de arbolado de veredas](https://catalogodatos.gub.uy/dataset/9c398873-c4bf-4c80-9eb8-3e450733d92d/resource/b1b12c60-62e7-4339-be9c-c8ebe33be350/download/datoscenso_arbolado_veredas-sanjose.csv), **10,882 belong to San José de Mayo**, including 681 without coordinates.

## Acquisition and identity

On 27 December 2026 the [downloader](../../scripts/download-south-america.ts) read the complete UTF-8 CSV. The [catalogue](https://catalogodatos.gub.uy/api/3/action/package_show?id=intendencia-san-jose-arbolado-san-jose) does not certify that the DataStore holds all rows. The CSV matched its catalogue checksum. The importer pins SHA-256 for the CSV, dictionary and terms. Review changes before refreshing.

- `Localidad:` determines the city, after folding accents, case and whitespace. The CSV also contains 1,865 Libertad, 523 Rodriguez and 84 Kiyú records. Kiyú is absent from the catalogue description. All 13,354 `GlobalID` and `ObjectID` values were distinct in the source. `ObjectID` identifies records within the release.
- The [dictionary](https://catalogodatos.gub.uy/dataset/9c398873-c4bf-4c80-9eb8-3e450733d92d/resource/5ca0f27d-ddb4-4ca9-83ac-77fa610309b0/download/metadatos-censo_arbolado_veredas-sanjose.xlsx-metadatos.csv) defines longitude as X and latitude as Y. Although the catalogue says WGS 1984 UTM 21S, the CSV holds signed geographic degrees near 56.71° W, 34.34° S. No projection is applied. The 10,201 mapped records have 10,189 distinct positions. Accuracy is unknown.
- The catalogue lists 2024–25. Record creation and editing dates cannot establish individual observation dates. Addresses, comments and staff fields are omitted.

## Reading the labels

Tree Atlas displays underscores in species labels as spaces and omits generic or missing names from species search. The `Estado vegetativo:` codes mean 1 Muy bueno, 2 Bueno, 3 Regular, 4 Malo, 5 Seco, 6 Tocón and 7 Sepa. These describe recorded condition. The last two indicate stumps and trunk bases. The atlas withholds species and diameter for those 594 rows and 118 flagged `Alcorque vacío` rows, retaining conflicting names in notes. The dictionary describes `si` as absence of the pit, so occupancy remains uncertain.

`DAP (cms):` means diameter in centimetres at 1.3 m. The atlas shows 7,837 positive values. Missing and zero values stay unknown. A further 18 readings over 300 cm appear in notes for review.

## Nota de origen

Intendencia de San José, Arbolado San José, Censo de arbolado de veredas. [Licencia de Datos Abiertos – Uruguay v0.1](https://www.gub.uy/agencia-gobierno-electronico-sociedad-informacion-conocimiento/sites/agencia-gobierno-electronico-sociedad-informacion-conocimiento/files/documentos/publicaciones/licencia_de_datos_abiertos_0.pdf). Tree Atlas seleccionó los registros de San José de Mayo, omitió campos y adaptó la presentación de los nombres, las medidas y los códigos de estado. Retain the provider, dataset, licence reference and description of changes when reusing the data.
