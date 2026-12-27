# Rome · Roma

[MASAF’s national register of monumental trees](https://www.masaf.gov.it/flex/cm/pages/ServeBLOB.php/L/IT/IDPagina/11260) includes a [Lazio workbook](https://www.masaf.gov.it/flex/cm/pages/ServeAttachment.php/L/IT/D/1%252F2%252F8%252FD.922c2ef86bfb0eb97b42/P/BLOB%3AID%3D11260/E/xls?mode=download) dated 23 November 2026. On 27 December 2026 the active sheet listed 210 entries. All 64 with `COMUNE` equal to `Roma` are included. The separate `Eliminazioni` sheet lists 19 removals across Lazio and is excluded.

## Reading the rows

- The 64 entries occupy 63 distinct positions. Six describe groups of trees. One group marker represents the register’s reference point for the whole group.
- Search the Italian or scientific name, the recorded locality or the `ID SCHEDA` reference. This release uses each reference once. Entry `01/H501/RM/12` is an _Aesculus hippocastanum_ in Via delle Tre Pile.
- The [adapter](../../scripts/civic/europe.py) reads positive single values for individual height in metres and stem circumference in centimetres. It omits group measurements, lists of measurements and locality labels containing numbers.

The [ministry’s recording instructions, Allegato 4](https://www.masaf.gov.it/flex/cm/pages/ServeAttachment.php/L/IT/D/2%252F9%252Fd%252FD.3146afc210b984b558bc/P/BLOB%3AID%3D11273/E/pdf?mode=download) specify WGS 84 for GPS readings. Tree Atlas applies that datum to the GIS columns, converting degrees, minutes and decimal-comma seconds to decimal degrees. The workbook alone does not state the datum.

The ministry publishes the register under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep the source, date and adaptation credit in [NOTICE](../../NOTICE).
