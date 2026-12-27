# Montréal · Arbres publics

[Ville de Montréal](https://donnees.montreal.ca/dataset/arbres) inventories publicly owned street and off-street trees. The city warns that positions can be inaccurate or outdated and some boroughs omit park trees. On 27 December 2026 its [consolidated CSV](https://donnees.montreal.ca/dataset/b89fd27d-4b49-461b-8e54-fa2b34a628c4/resource/64e28fe6-ef37-437a-972d-d1d3f1f7d891/download/arbres-publics.csv) contained 340,056 rows in 13 boroughs. Other borough exports and the separate diameter history overlap this inventory.

## Reading the rows

- Use `INV_TYPE` and `EMP_NO` together. The release includes 118,299 H and 221,757 R records, with only 247,978 distinct placement numbers. Joining the type and number with a hyphen gives a unique, searchable tag. For instance, `H-6` is a Skyline honey-locust in Ahuntsic-Cartierville with a reported planting year of 2004.
- The [adapter](../../scripts/civic/montreal.py) retains scientific names and joins French and English common names. The 631 entries classified as `Divers / Others` have no name. Only the borough is shown for location. Street addresses, diameter and survey date are omitted.
- Planting dates must fall between 1901 and the file update and agree with any reported survey date. The adapter retains the year only. It omitted 254 conflicting or implausible dates, including years with missing digits.

## Position checks

Latitude and longitude are checked against the city’s [administrative boundaries](https://donnees.montreal.ca/dataset/limites-administratives-agglomeration) in WGS 84 and its [archived land outline](https://donnees.montreal.ca/dataset/limites-terrestres). This conservative test can hide valid shoreline or boundary trees. A single position represented up to 1,395 records.

The checks leave 329,836 distinct mapped points. A further 10,220 rows remain searchable without markers. In order, two lack coordinates, 1,820 fall outside the named borough, 724 fail the land check and 7,674 share a position.

The [city catalogue](https://donnees.montreal.ca/api/3/action/package_show?id=arbres) and data store counts bracket the download. File size, update timestamp and catalogue hash must remain unchanged. The two boundary files are pinned by SHA-256. All three sources are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep the city and adaptation credits in [NOTICE](../../NOTICE).
