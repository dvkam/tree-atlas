# Warsaw · Warszawa · natural monuments

[Poland’s General Directorate for Environmental Protection (GDOŚ)](https://www.gov.pl/web/gdos/dostep-do-danych-geoprzestrzennych) publishes the national register of protected natural features. On 27 December 2026 its [WFS point layer](https://sdi.gdos.gov.pl/wfs?service=WFS&request=GetCapabilities) returned 119,958 features. The [adapter](../../scripts/civic/warsaw.py) selected all 2,437 features with municipal prefix `PL.ZIPOP.1393.PP.1465011.`, then kept the 2,284 labelled `drzewo`. The [register entry for monument 1629](https://crfop.gdos.gov.pl/CRFOP/widok/viewpomnikprzyrody.jsf?fop=PL.ZIPOP.1393.PP.1465011.1629) confirms the Warsaw municipality. This source is independent of the city’s street-tree map.

## Reading the rows

- The tree entries belong to 441 different monuments. There are 334 single-object entries and 1,950 entries in multi-object monuments, including 1,489 members of avenues. The release key is `gid`. Search `kodinspire` to see entries sharing a monument reference.
- The register combines Polish and scientific names in `gatunek`. For example, `85569` records _Acer platanoides_ as Klon pospolity (Klon zwyczajny). One azalea is classed as a tree by the source. Registration dates are legal dates and are excluded from observations.
- Requests in EPSG:4326 return longitude and latitude. The 2,284 selected entries occupy 2,281 positions. Forty-three are stored as single-member MultiPoints. All were unwrapped without moving their coordinates.

The downloader checks increasing `gid` values and each page length between matching national hit counts. Edits preserving the count can still occur during paging. The government catalogues for [the register](https://api.dane.gov.pl/1.4/datasets/471) and [the map service](https://api.dane.gov.pl/1.4/datasets/485) identify [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The WFS lists no fees or access constraints. [NOTICE](../../NOTICE) credits GDOŚ.
