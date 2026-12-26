# Helsinki street and park trees

Source credit is **PuuAtlas of City of Helsinki**, [Helsingin kaupungin puurekisteri](https://avoindata.suomi.fi/data/en_GB/dataset/helsingin-kaupungin-puurekisteri), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Tree Atlas transforms coordinates and selects and labels fields. Coverage is strongest along streets, partial in parks and excludes forest. Maintenance is irregular.

On 26 December 2026 the [sorted WFS 2.0 CSV](https://kartta.hel.fi/ws/geoserver/avoindata/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=avoindata:Puurekisteri_piste&outputFormat=csv&sortBy=id) contained 68,312 records, matching counts before and after. All rows have points. The export gives EPSG:3879 northing then easting. Reversing the axes before projection to WGS84 reproduced the first five WFS longitude and latitude pairs within 0.00000003° per axis. This checks transformation, not surveying accuracy.

- `id` is unique within this release. There are 68,307 distinct coordinate pairs. Records 35249 and 50149 both carry `tunnus` K-49811 and the same location, with different diameter classes. Both remain discoverable.
- Finnish street and park labels and common names are preserved. The scientific label joins `suku` and `laji`. The 567 unspecified or unidentified labels, eight common-name catalogue notices and seven damaged genus strings are preserved in notes, excluded from the respective name fields.
- `kokoluokka` is a breast-height diameter class in centimetres. The open class starts at 70 cm. Missing classes stay unknown. No girth or precise diameter is inferred.
- `istutusvuosi` is the planting year. Eighteen out-of-range or future values remain in notes. `paivitetty_tietopalveluun` is a service update date and supplies no observation date.
