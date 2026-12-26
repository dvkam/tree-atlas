# Bratislava public greenery survey

Magistrát hlavného mesta SR, Bratislava publishes [Zameranie verejnej zelene v Bratislave](https://data.bratislava.sk/datasets/c676285f8534424e86495859594f53be_0/about) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [city catalogue record](https://data.bratislava.sk/api/search/v1/collections/dataset/items/c676285f8534424e86495859594f53be) names the publisher, licence and public FeatureServer. Its URL includes `test`. The city catalogue and the service agree on the item ID. Tree Atlas uses the [tree point layer](https://services8.arcgis.com/pRlN1m0su5BYaFAS/arcgis/rest/services/Zameranie_zelene_v_Bratislave_test/FeatureServer/0?f=json) only, separately from planting campaigns. The service transforms coordinates and Tree Atlas selects fields.

**Search by locality, district, tag or record ID.** The survey supplies no species names. It does not establish a total for all trees in Bratislava or confirm their current condition.

## Acquisition and checks

On 26 December 2026 the full layer returned **302,439 records**, of which 302,438 had positions. [The download script](../../scripts/download-europe.ts) checked 152 ordered pages against all `OBJECTID` values, with matching counts, ID sets and layer edit dates before and after paging. IDs are release-scoped. `GS_ID` is a separate tag, present and distinct on every row.

- The service transformed EPSG:3857 points to WGS84. The atlas retains all 302,298 distinct pairs and all coincident records. The independent `Shape IS NULL` query identified one record, 114922 on Irkutská, which stays searchable. Position method and accuracy are unspecified.
- `lokalita` and `NM4` supply Slovak locality and district labels. There were 6,236 absent locality labels and 40 absent district labels. Every record had at least one.
- The service labels `vyska_7` as `Výška stromu (m)`. There were 301,986 heights in metres and 453 absent values. Three above 50 m remain as supplied with review notes. The date the survey was received is not used as an observation or planting date.
