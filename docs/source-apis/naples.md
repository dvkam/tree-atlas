# Naples · Napoli

The [Campania workbook](https://www.masaf.gov.it/flex/cm/pages/ServeAttachment.php/L/IT/D/1%252F6%252F2%252FD.ebffe2d46d49a7712b63/P/BLOB%3AID%3D11260/E/xls?mode=download) of [Italy’s national register of monumental trees](https://www.masaf.gov.it/flex/cm/pages/ServeBLOB.php/L/IT/IDPagina/11260) is dated 23 November 2026. Retrieved on 27 December 2026, its active sheet contains 409 entries. All 52 labelled `Napoli` in the `COMUNE` column are included. Seven removals on the separate regional `Eliminazioni` sheet are excluded.

## Reading the rows

- The 52 entries occupy 51 positions. Seven are groups with a single reference point. This selection includes ornamental plants, including a group of _Strelitzia reginae_.
- Search the scientific or Italian name, the locality or the unique `ID SCHEDA` reference within this release. Entry `01/F839/NA/15` is the platano comune in Via Ammiraglio Ferdinando Acton.
- The [adapter](../../scripts/civic/europe.py) keeps a positive single height in metres or stem circumference in centimetres for individual records. It excludes measurement lists, group dimensions and locality labels containing numbers.

The [ministry’s recording instructions, Allegato 4](https://www.masaf.gov.it/flex/cm/pages/ServeAttachment.php/L/IT/D/2%252F9%252Fd%252FD.3146afc210b984b558bc/P/BLOB%3AID%3D11273/E/pdf?mode=download) specify WGS 84 for GPS readings. Tree Atlas applies that datum to the GIS columns, converting degrees, minutes and decimal-comma seconds to decimal degrees. The workbook alone does not state the datum.

MASAF publishes the register under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Retain the source, date and adaptation credit in [NOTICE](../../NOTICE).
