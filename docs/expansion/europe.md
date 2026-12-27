# European capital coverage

**27 December 2026 UTC.** The local catalogue now covers **15 of 44** core capitals. [Prague](../source-apis/prague.md) adds 195 individual protected-tree points inside the municipal boundary. [Reykjavík](../source-apis/reykjavik.md) adds 38 notable-tree entries, including a grove. The dated register below preserves the earlier evidence and priorities.

## Audit on 26 December 2026

**26 December 2026 UTC.** Nine of 44 European capitals have a release in the [public manifest](https://dvkam.github.io/tree-atlas/data/manifest.json) checked at 10:59 UTC. Eight have broader inventories and Brussels has a selected heritage inventory. The local build adds Copenhagen, Helsinki, Riga and Bratislava for **13 of 44**. It leaves 31 core capitals and all seven additional cases without a capital-specific release.

| Snapshot                                             | Inventories | Source records | Capitals represented |
| ---------------------------------------------------- | ----------: | -------------: | -------------------: |
| Public site, 15 December manifest                    |          44 |      7,613,318 |                    9 |
| Local build with Copenhagen, Helsinki and Nottingham |          47 |      7,748,187 |                   11 |
| Ten-city and Dublin expansion                        |          66 |     10,700,383 |                   13 |

Copenhagen and Helsinki contribute 89,059 records. Nottingham adds 45,810 records outside the capital count. London and Camden represent one capital. The [national Luxembourg collection](../source-apis/luxembourgnational.md) does not establish a Luxembourg City inventory. Coverage means a capital-specific release, even if its manager, area or type of tree is limited. None of the counts measures how many physical trees a city has.

The core list uses [UN M49 Europe](https://unstats.un.org/unsd/methodology/m49/overview/) and includes 43 UN members plus the Holy See. It excludes dependencies and constituent-country capitals. Amsterdam is the Dutch capital, Bern is the Swiss federal city and Vatican City represents the Holy See. The additional list includes Cyprus, the South Caucasus, Türkiye, Kazakhstan and Kosovo. `XK` is a working code without a position on recognition.

## Local additions and next checks

This branch represents 13 of the 44 capitals when protected-tree studies count. The two Irish county registers cover [South Dublin](../source-apis/southdublin.md) and [Dún Laoghaire-Rathdown](../source-apis/dunlaoghaire.md). Dublin City remains on hold.

- [Bratislava](../source-apis/bratislava.md) adds 302,439 survey records, 302,438 mapped. Search by locality or ID. The source supplies no species names.
- [Riga](../source-apis/riga.md) adds a protected-tree study with 1,345 records.
- **Dublin** needs a decision on geometry and identity before import. Only 14,826 references matched one row on both sides of the CSV and Shapefile. [Review the file comparison](../source-research.md). For **Prague**, the [national heritage register](https://data.nature.cz/ds/56) has individual points, parent objects, lines and polygons. Do not combine counts across those layers.
- **Brussels** could add the [city inventory covering three public managers](https://opendata.brussels.be/explore/dataset/arbres-bomen-vbx-be-bm/). The CC BY 4.0 CSV returned 31,695 rows between matching totals. Manager and ID together gave just 31,472 distinct keys. Species was missing from 1,904 rows. Verify overlap with heritage records and review the listed Google Maps credit. Exclude photos and map links.
- **Sofia** needs rights and overlap checks. The [2019 file](https://api.sofiaplan.bg/datasets/336) shares 2,774 exact coordinates with the [2021 file](https://api.sofiaplan.bg/datasets/568). The [type dictionary](https://api.sofiaplan.bg/datasets/149) includes stump and absence codes. In the 2021 file, 7,667 rows lack Latin names. Do not use shared coordinates as identity or merge these files with automated crown detections.

## How to read the register

The [register](europe.json) covers all 51 capitals. Each entry gives the capital’s local name, publisher, links, audit date, scope, tested access, record count, identifier, geometry, encoding, licence, attribution, evidence and next action. Null means unknown or inapplicable. `count` refers only to the named primary release, file or service layer. It can cover a region or country. `releaseIds` records public releases for published rows and local releases for pilots. Never sum counts across files or infer a city total from a national one.

| Status        | Meaning                                                                               |
| ------------- | ------------------------------------------------------------------------------------- |
| Published (9) | Verified against the dated public manifest and acquisition provenance.                |
| Pilot (4)     | Verified local release, absent from the checked public manifest.                      |
| Candidate (3) | Named distribution and terms warrant further testing. Publication still needs review. |
| Hold (15)     | Specific issue with access, rights, coverage or interpretation.                       |
| Lead (20)     | Discovery only, including alternate products, directories and unsuccessful searches.  |

Priority 1 covers local validation and near-term tests. Priority 2 covers identified sources needing further work. Priority 3 covers discovery and unsuitable substitutes. Published rows have no priority. `full` means all rows of the specified file or layer were parsed, sometimes with a limited field selection. `sample` means selected rows. `count` fetched no feature rows. `metadata`, `viewer`, `directory` and `failed` describe the evidence boundary. A failed request is inconclusive. Some links are the attempted endpoints.

Use the [source rules](../source-apis/index.md#rules-for-every-source) and [NOTICE](../../NOTICE) before any publication. Keep IDs release-scoped unless continuity is documented. Confirm units, dates and position methods. Exclude personal fields and images. Check the terms of the actual distribution separately from viewer terms. Each release needs its own rights review and attribution.

## European states

| Country                | Capital and source       | Status    | Priority | Scope or next check                                                      |
| ---------------------- | ------------------------ | --------- | -------: | ------------------------------------------------------------------------ |
| Albania                | [Tirana][AL]             | Lead      |        3 | City portal blocked at proxy. Retry municipal catalogue.                 |
| Andorra                | [Andorra la Vella][AD]   | Hold      |        2 | 38 historical tree entries and 14 groves. Verify rights and locations.   |
| Austria                | [Vienna][AT]             | Published |        — | Public register. Recheck ordered WFS keys.                               |
| Belarus                | [Minsk][BY]              | Lead      |        3 | Cadastral viewer only. Check municipal tree register.                    |
| Belgium                | [Brussels][BE]           | Published |        — | 4,789 remarkable trees only. Wider city file needs a separate decision.  |
| Bosnia and Herzegovina | [Sarajevo][BA]           | Lead      |        2 | Canton maintenance totals. Check age-group overlap and cadastre.         |
| Bulgaria               | [Sofia][BG]              | Hold      |        2 | 9,074 features in 2021 file. Check rights and earlier overlap.           |
| Croatia                | [Zagreb][HR]             | Hold      |        2 | 164,632 matches in a static copy. Find maintained source and grant.      |
| Czechia                | [Prague][CZ]             | Candidate |        2 | 17,034 national heritage points. Establish Prague coverage.              |
| Denmark                | [Copenhagen][DK]         | Pilot     |        1 | 20,747 street records. Preserve uuid over repeated id.                   |
| Estonia                | [Tallinn][EE]            | Hold      |        2 | 319 matches for affected elms. Verify monitoring scope and terms.        |
| Finland                | [Helsinki][FI]           | Pilot     |        1 | 68,312 street and park records. Preserve diameter classes.               |
| France                 | [Paris][FR]              | Published |        — | Keep records with repeated keys and retain ODbL obligations.             |
| Germany                | [Berlin][DE]             | Published |        — | Street and park records. Current status inferred from layer.             |
| Greece                 | [Athens][GR]             | Hold      |        2 | National Garden catalogue. WFS failed and licence missing.               |
| Holy See               | [Vatican City][VA]       | Lead      |        3 | Garden remit confirmed. Verify a publishable register.                   |
| Hungary                | [Budapest][HU]           | Hold      |        2 | Map covers multiple managers. Verify district and export terms.          |
| Iceland                | [Reykjavík][IS]          | Candidate |        1 | 38 notable trees. Review moral rights and dates.                         |
| Ireland                | [Dublin][IE]             | Hold      |        1 | 2024 files disagree. Resolve references, groups and projection.          |
| Italy                  | [Rome][IT]               | Candidate |        1 | 64 Roma records in the 210-entry Lazio list. Confirm datum.              |
| Latvia                 | [Riga][LV]               | Pilot     |        1 | 1,345 protected trees. Limited coverage.                                 |
| Liechtenstein          | [Vaduz][LI]              | Hold      |        2 | Conservation objects. Verify tree and municipality scope first.          |
| Lithuania              | [Vilnius][LT]            | Hold      |        2 | Two layers above six million matches. Resolve lineage and rights.        |
| Luxembourg             | [Luxembourg City][LU]    | Hold      |        2 | 24,054 city matches. No distribution grant established.                  |
| Malta                  | [Valletta][MT]           | Lead      |        3 | Protected sites only. Seek an individual register.                       |
| Moldova                | [Chișinău][MD]           | Lead      |        3 | Verify coverage of green-space and park managers.                        |
| Monaco                 | [Monaco][MC]             | Hold      |        2 | Official tree GIS documented. Seek a licensed public export.             |
| Montenegro             | [Podgorica][ME]          | Lead      |        3 | Separate pruning and nursery activity from stock.                        |
| Netherlands            | [Amsterdam][NL]          | Published |        — | Master data include management locations and unlocated rows.             |
| North Macedonia        | [Skopje][MK]             | Hold      |        2 | City cadastre includes shrubs. Sign-in prompt, no public feed confirmed. |
| Norway                 | [Oslo][NO]               | Hold      |        2 | 59,497 matches. Check licence, felling and staff fields.                 |
| Poland                 | [Warsaw][PL]             | Hold      |        2 | City greenery map failed. Verify a downloadable field inventory.         |
| Portugal               | [Lisbon][PT]             | Published |        — | Municipal Arvoredo layer. Retain requested city credit.                  |
| Romania                | [Bucharest][RO]          | Lead      |        2 | Green register unavailable. Check sector coverage.                       |
| Russia                 | [Moscow][RU]             | Lead      |        3 | Data portal unavailable. Recheck municipal register.                     |
| San Marino             | [City of San Marino][SM] | Lead      |        3 | Territory portal. Check capital castello coverage.                       |
| Serbia                 | [Belgrade][RS]           | Lead      |        2 | Operator reports 56,513 avenue trees. Find the underlying inventory.     |
| Slovakia               | [Bratislava][SK]         | Pilot     |        1 | 302,439 records, one without a position. No species field.               |
| Slovenia               | [Ljubljana][SI]          | Lead      |        2 | Campaigns and species guide. Verify mapped assets.                       |
| Spain                  | [Madrid][ES]             | Published |        — | Municipal inventory excludes forest, palms and some managers.            |
| Sweden                 | [Stockholm][SE]          | Lead      |        3 | Laser crown products. Seek field register.                               |
| Switzerland            | [Bern][CH]               | Published |        — | Municipal register. Verify scope of ArcGIS reuse on refresh.             |
| Ukraine                | [Kyiv][UA]               | Lead      |        3 | Removal acts and park map. Seek current tree records.                    |
| United Kingdom         | [London][GB]             | Published |        — | GLA and Camden are partitioned. Count London once.                       |

## Additional cases

| Country    | Capital and source | Status | Priority | Scope or next check                                          |
| ---------- | ------------------ | ------ | -------: | ------------------------------------------------------------ |
| Armenia    | [Yerevan][AM]      | Lead   |        3 | Green-area layers. Seek a separate point survey.             |
| Azerbaijan | [Baku][AZ]         | Lead   |        3 | Planting campaigns and city map. Verify maintained stock.    |
| Cyprus     | [Nicosia][CY]      | Hold   |        2 | Two national CSVs lack coordinates and confirmed city scope. |
| Georgia    | [Tbilisi][GE]      | Lead   |        3 | GIS unavailable. Check city planning catalogue.              |
| Kazakhstan | [Astana][KZ]       | Lead   |        3 | Portal lists felling permits. Seek municipal tree stock.     |
| Kosovo     | [Pristina][XK]     | Lead   |        3 | Geoportal and environment office. Verify bilingual coverage. |
| Türkiye    | [Ankara][TR]       | Lead   |        3 | Municipal services blocked. Recheck district and park scope. |

[AD]: https://www.govern.ad/ca/tematiques/medi-ambient-i-sostenibilitat/paisatge/arbres-i-arbredes-singulars
[AL]: https://opendata.tirana.al/
[AM]: https://www.yerevan.am/en/nature-protection/
[AT]: ../source-apis/vienna.md
[AZ]: https://baku-ih.gov.az/
[BA]: https://www.park.ba/?page_id=9844
[BE]: ../source-apis/brussels.md
[BG]: https://sofiaplan.bg/api/
[BY]: https://map.nca.by/
[CH]: ../source-apis/bern.md
[CY]: https://www.data.gov.cy/el/dataset/memonomena-dentra-mnimeia-tis-fysis-ektos-ton-kratikon-dason
[CZ]: https://data.nature.cz/ds/56
[DE]: ../source-apis/berlin.md
[DK]: https://www.opendata.dk/city-of-copenhagen/gadetraeer
[EE]: https://gis.tallinn.ee/portal/sharing/rest/content/items/263722e5edf94ef381dc0a1da0e9c41b?f=json
[ES]: ../source-apis/madrid.md
[FI]: https://avoindata.suomi.fi/data/en_GB/dataset/helsingin-kaupungin-puurekisteri
[FR]: ../source-apis/paris.md
[GB]: ../source-apis/london.md
[GE]: https://maps.tbilisi.gov.ge/
[GR]: https://opendata.cityofathens.gr/dataset/gis-athens-8303d4c8-371b-11ec-b388-0242ac120009
[HR]: https://gis.zagreb.hr/portal/sharing/rest/content/items/469900c35beb41ef952c844c811b1a64?f=json
[HU]: https://budapest.hu/hirek/2024/01/11/ujbuda-csatlakozasaval-ujabb-kerulettel-bovult-a-bp-fatar-alkalmazas
[IE]: https://data.gov.ie/dataset/tree-dcc
[IS]: https://www.arcgis.com/sharing/rest/content/items/3b32e7f72cee4250906593558a1034a3?f=json
[IT]: https://www.masaf.gov.it/flex/cm/pages/ServeBLOB.php/L/IT/IDPagina/11260
[KZ]: https://www.gov.kz/memleket/entities/astana-upr?lang=en
[LI]: https://service.geo.llv.li/download/
[LT]: https://maps.vilnius.lt/lt/map/zaliasis-vilnius
[LU]: https://www.vdl.lu/fr/visiter/loisirs-et-nature/arbres/cadastre
[LV]: https://data.gov.lv/dati/dataset/rigas-dizkoku-datubaze
[MC]: https://www.gouv.mc/action-gouvernementale/poursuivre-la-transition-energetique-et-renaturer-la-ville/publications/le-code-de-l-arbre
[MD]: https://www.chisinau.md/ro/im-asociatia-de-gospodarire-a-spatiilor-verzi-20355.html
[ME]: https://podgorica.me/zelenilo-d-o-o/
[MK]: https://zivotnasredina.skopje.gov.mk/
[MT]: https://portal.data.gov.mt/dataset/tree-protected-areas
[NL]: ../source-apis/amsterdam.md
[NO]: https://www.oslo.kommune.no/natur-kultur-og-fritid/trar-i-oslo/kart-over-trar-i-oslo/
[PL]: https://zzw.waw.pl/nasze-dzialania/zielen/zarzadzanie-zielenia/
[PT]: ../source-apis/lisbon.md
[RO]: https://www.pmb.ro/
[RS]: https://www.zelenilo.rs/delatnosti/odrzavanje-zelenih-povrsina/drvoredi
[RU]: https://data.mos.ru/
[SE]: https://dataportalen.stockholm.se/
[SI]: https://www.ljubljana.si/sl/ljubljana/zelena/drevesa-v-mestu
[SK]: https://data.bratislava.sk/datasets/c676285f8534424e86495859594f53be_0/about
[SM]: https://www.gov.sm/pub2/GovSM/Territorio.html
[TR]: https://seffaf.ankara.bel.tr/
[UA]: https://data.kyivcity.gov.ua/dataset/dani-pro-zeleni-nasadzhennia-shcho-pidliahaiut-vyd
[VA]: https://www.vaticanstate.va/en/other-bodies/vatican-gardens.html
[XK]: https://prishtina.rks-gov.net/sektori-per-mbrojtjen-e-mjedisit-dhe-energjise-efiqiente/
