# Tree inventories in Asia and the Americas

The [current source register](../source-apis/index.md) supersedes the acquisition plans below. This branch includes Québec City, Boston, Tokyo, New York City, unincorporated Los Angeles County, Buenos Aires, Vancouver, Cambridge in Massachusetts, Bucaramanga and San Francisco. Consult each city page for coverage and licensing.

## Initial research snapshot

On 26 December 2026, **12 sources qualified for acquisition tests**. Two passed complete file checks. These were research candidates at the time of this survey. The [research table](world.json) covers 42 investigations across 40 place labels, including districts and overlapping surveys. It samples 20 country or territory codes. Coverage is strongest in the US, Canada, Colombia and East Asia. Central America, the Caribbean and much of South, Central and Southeast Asia need more work.

## First acquisitions

Start with two complete snapshots and a Japanese road survey. Together they test French field definitions, English site categories, Japanese search and repeated identifiers before adding larger downloads.

| Inventory                                                                                            | Evidence and next decision                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Québec City](https://www.donneesquebec.ca/recherche/api/3/action/package_show?id=vque_26)           | The CC BY 4.0 Shapefile had 160,694 unique IDs and 160,362 distinct positions. DataStore totals agreed before and after. The first 100 IDs and coordinates matched the CSV. Preserve private-site scope, omit street numbers and distinguish chest, stump and average diameters. |
| [Boston](https://data.boston.gov/api/3/action/package_show?id=bprd-trees)                            | The PDDL CSV had 55,227 distinct IDs and 55,220 distinct positions. Both service counts and the distribution of species labels matched. At least 3,054 records represent vacant sites, scheduled plantings or stumps. Classify them before building species suggestions.         |
| [Tokyo, 23 wards](https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029)                 | Decode CP932, preserve Japanese road names and keep each row within its release. All 100 samples shared one road reference. Use the [earlier complete check](../source-research.md) to retest duplicates. Keep Tama separate until its seven anomalous longitudes are resolved.  |
| [Buenos Aires](https://data.buenosaires.gob.ar/api/3/action/package_show?id=arbolado-publico-lineal) | Start with the 2017–18 street census. The first 100 IDs occupied only 66 positions. Show every co-located result and keep the census years visible. The parks file needs its own date check.                                                                                     |

Then test **San Francisco, Vancouver and Calgary**. San Francisco's 144,783 distinct IDs include 5,753 records without points. Keep them searchable. Vancouver omits unlocated trees upstream. Calgary reports 580,986 unique asset IDs, with species populated on only 460,190 rows. Benchmark geometry and search separately before tackling Bogotá's 1,481,705 mixed plant records.

Canada's federal catalogue confirms the same licence and resource URLs for [Québec City](https://open.canada.ca/data/en/api/3/action/package_search?q=%22Arbres%20r%C3%A9pertori%C3%A9s%22&rows=6) and [Montréal](https://open.canada.ca/data/en/api/3/action/package_search?q=%22Public%20Trees%22&rows=8). [US Data.gov](https://catalog.data.gov/dataset/street-tree-list) links the same San Francisco ID and PDDL as [Public Works](https://data.sfgov.org/api/views/tkzw-k3nq.json). All 20 sampled point geometries matched the separate coordinate columns. These mirrors corroborate metadata. The publishing agency controls the grant.

## Where access and permission diverge

- **Mexico City.** [UNAM's November progress layer](https://www.arcgis.com/sharing/rest/content/items/8b8d70ce0b1f423e98732eda65d0f731?f=json) returned 1,803,843 matches. The schema includes panorama references, two potential keys and no clear species field. Establish whether positions describe stems or observations. Look for an authorized species table keyed by tree ID. Keep preliminary surveys, user identifiers and imagery out.
- **Panama City.** Search the [national catalogue](https://www.datosabiertos.gob.pa/api/3/action/package_search?q=%C3%A1rboles) for `árboles` and filter by Municipio de Panamá. January's CC0 inspection CSV has two headers and groups species by site. Follow up on an underlying asset register with one tree per key and a point for each observation. The inspection licence applies only to that series.
- **No confirmed grant.** Keep Singapore, Niterói and similar services out of search, downloads and the picker. Record the service owner, item ID and uncertainty. Look for an expressly licensed distribution or written permission covering transformation, redistribution and retention of historical snapshots. Without that, retain a research link only.

## Preprocessing and discovery

1. Preserve original strings and identifiers. Decode before parsing. Map headers and status codes through a reviewed dictionary. Cali uses semicolons and decimal commas. Bogotá codes start with zeros. Hong Kong's 805-value species dictionary matched all 20 sample codes. Preserve explicit unknown codes.
2. Keep diameter, circumference, measurement height and units separate. Never infer planting dates from edits. Match source coordinates against known axes and sample positions. Hong Kong EPSG:2326 converted to within 0.00000046° per axis of the service's WGS 84 output. This tests axis handling only.
3. Index native and reviewed alternate city names. Try `Tokyo`, `Tōkyō` and `東京` for the same place. Cover `臺北` and `台北`, `서울` and `Seoul`, and `באר שבע` and `Beersheba`. Rank exact spelling first. The current [normalizer](../../src/normalize-text.ts) folds both ガ and カ to カ and strips Thai tone marks. Test input composition, right-to-left tags and search parity before launch. Local names and scientific labels stay visible.
4. Offer only released inventories. Show place, country, scope and survey period together. Group Tokyo road surveys under one place while keeping separate links. Confirm all pages, unique release keys, valid bounds, source credit, exclusions, cold-load budgets and browser/backend parity before enabling a city.

## Reading the table

`candidate` means suitable for acquisition tests, `hold` marks a specific blocker and `lead` records an early search. Priority 1 is the first test group, 2 the next investigation and 3 longer-term research. `access` distinguishes 2 complete files, 22 samples, 3 counts, 10 metadata checks and 5 viewer, directory or failed lookups. A sample is typically 20 API records or the first 100 CSV rows. Samples are not random. `count` is the record total at the stated evidence level. Null means unverified. A download URL can point to an API page or an inaccessible file. Check `evidenceUrls`, `reuse` and `next` before using it. Retrieval dates do not date the trees.
