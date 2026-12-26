# Copenhagen street trees

[Københavns Kommune, Gadetræer](https://www.opendata.dk/city-of-copenhagen/gadetraeer) publishes street trees under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [licence record](https://admin.opendata.dk/api/3/action/package_show?id=gadetraeer) names the city. Tree Atlas selects fields, adapts labels and retains Danish names.

On 26 December 2026 both WFS 1.1 counts and the [complete WFS 1.0 CSV](https://wfs-kbhkort.kk.dk/k101/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=k101:gadetraer&outputFormat=csv&SRSNAME=EPSG:4326) gave 20,747 records. All points use longitude then latitude (EPSG:4326). There are 20,733 distinct coordinate pairs. Position method and accuracy are unspecified.

- The release key is `uuid`. Ten `id` values recur, so the tag alone cannot identify a tree.
- The display uses `traeart`, `dansk_navn` and `bydelsnavn`. The 461 notices of no Danish name are kept as notes. Names, including cultivar spelling, remain in the publisher’s language.
- `planteaar` supplies planting year. One future value remains in a note. No survey date, physical dimensions or live status are inferred.
- Donor information, photos, free text and other administrative fields are excluded.
