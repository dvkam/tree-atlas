# Gdańsk — not published

Reviewed 26 December 2026 for issue #14. The October connection failures did not recur on the WFS metadata and count requests. A complete retrieval remains unverified. See the [withheld locations](index.md#not-published).

## Access and terms

The [GZZ catalogue](https://ckan.multimediagdansk.pl/dataset/drzewa-w-gdansku) says “No License Provided” and its [CKAN metadata](https://ckan.multimediagdansk.pl/api/3/action/package_show?id=drzewa-w-gdansku) lacks a licence ID and title. The [city's open-data terms](https://gdansk.pl/otwarte-dane-w-gdansku/warunki-korzystania-z-danych,a,123800) allow free use of portal data unless a description specifies otherwise. They ask users to credit the source and time of acquisition and avoid disrupting access. Confirm that these terms cover redistribution of the externally hosted service and both name dictionaries before acquiring records.

## WFS evidence

[Capabilities](https://geogdansk.pl/server/services/GZDiZ/Gdanska_Zielen_WFS/MapServer/WFSServer?service=WFS&request=GetCapabilities), [schema](https://geogdansk.pl/server/services/GZDiZ/Gdanska_Zielen_WFS/MapServer/WFSServer?service=WFS&version=2.0.0&request=DescribeFeatureType&typeNames=Gdanska_Zielen_WFS:Drzewa) and [count only](https://geogdansk.pl/server/services/GZDiZ/Gdanska_Zielen_WFS/MapServer/WFSServer?service=WFS&version=2.0.0&request=GetFeature&typeNames=Gdanska_Zielen_WFS:Drzewa&resultType=hits) returned HTTP 200. WFS 2.0 reported 31,691 matches and returned zero records.

- `Gdanska_Zielen_WFS:Drzewa` advertises EPSG:2177 and a nullable point. Check axis order, collection method, missing positions and complete paging.
- Test optional `GlobalID` and `Identyfikator_globalny` for uniqueness and persistence. The publisher distinguishes the arbotag from an inventory number.
- Join both Polish and Latin integer codes to the published dictionaries. Keep the two circumference fields distinct. The field at 130 cm is text and the one at 100 cm is an integer. Verify units and status values, including the planting, replacement and witness categories described in CKAN.
