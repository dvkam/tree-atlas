# Bucaramanga municipal census

Alcaldía de Bucaramanga, Santander publishes [01. BASE DE DATOS CENSO ARBOREO BUCARAMANGA 2018](https://www.datos.gov.co/d/3ah4-2b5a). Tree Atlas selects and formats fields from this census. The separate Bucaramanga inventory, including these adaptations, is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep the source credit, link, licence and description of changes when reusing the adapted records. Share-alike applies to adaptations of this inventory.

## Acquisition and checks

The [catalogue](https://www.datos.gov.co/api/views/3ah4-2b5a.json) describes November–December **2018**, but every `fecha_captura` in the [data](https://www.datos.gov.co/resource/3ah4-2b5a.json) falls between **14 November and 7 December 2017**. The atlas shows the publisher’s individual capture dates and explains the discrepancy in the coverage note. Neither the title year nor the portal update time replaces those dates.

- On 26 December 2026, counts and view revisions before and after paging agreed with all **30,120 records**. Text `objectid` values sort lexicographically and identify records within this release. All 30,120 plate numbers (`num_plaqueta`) were also distinct and remain searchable as tags.
- Geographic longitude (`long_`) and latitude (`lat`) are present throughout, with 30,105 distinct coordinate pairs. The source does not specify a datum, survey method or accuracy. The atlas preserves every position within its checked local extent.
- Names retain Spanish accents and publisher spellings. The atlas treats `NN` as a missing value in each name field independently. Three records with unnamed scientific labels still have a common name. Barrio and comuna supply the location.
- The dictionary defines `dap` as diameter at breast height in centimetres. The atlas preserves 29,557 positive readings, leaving 563 zeros unknown. The source’s decimal precision is no measure of field accuracy. Height units are unspecified. The atlas omits heights, photos, free text and health classifications and does not infer present condition.
