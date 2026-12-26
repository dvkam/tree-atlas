# Luxembourg City — not published

Reviewed 26 December 2026 for issue #14. The [city cadastre](https://www.vdl.lu/fr/visiter/loisirs-et-nature/arbres/cadastre) cites 23,126 trees in May 2025. The October 2026 sample returned Latin names and WGS84 points. Neither establishes the current full count.

[Arbres (Service Parcs)](https://maps.vdl.lu/arcgis/rest/services/DYNDATA/SCENERY/FeatureServer/0?f=json) and its [SCENERY portal item](https://maps.vdl.lu/portal/sharing/rest/content/items/89dc073d298b45ef8bb5682b75cbca42?f=json) returned HTTP 200. The layer's copyright text is empty and the item's `licenseInfo` is null. The item credits Ville de Luxembourg, Service Topographie et géomatique. A [national catalogue search](https://data.public.lu/api/1/datasets/?q=cadastre%20des%20arbres) returned no matches for that phrase. The [national remarkable trees](luxembourgnational.md) have a separate licence and scope.

No rows were requested in December. Before bulk use, establish redistribution terms, check `BAUMID` against `OBJECTID` across complete pages, verify native EPSG:3857 points and missing geometry, and confirm the units of height and crown diameter. Retain the German and Latin names separately. See the [withheld locations](index.md#not-published).
