# Reykjavík notable trees

[Reykjavíkurborg – LUKR](https://www.arcgis.com/sharing/rest/content/items/3b32e7f72cee4250906593558a1034a3?f=json) publishes Merk tré í Reykjavík. The [27 December 2026 acquisition](../../public/data/releases/reykjavik-5e1ed746559de144/provenance.json) includes **38 selected entries**, including neighbourhood and award selections and one grove.

## Terms and scope

The item permits unrestricted use subject to respect for moral rights. Users are responsible for keeping track of changes. [NOTICE](../../NOTICE) retains the Icelandic terms and publisher credit. Tree Atlas selects factual fields, preserves Icelandic names and source credits, and requests converted coordinates. Narratives, links and images are excluded. The city has not been asked to endorse this adaptation.

## Acquisition and checks

The importer checks the item terms, organisation and [point layer](https://lukrgatt.reykjavik.is/server/rest/services/OpinGognNatturufar/Merk_Tre_i_Reykjavik/MapServer/0). The complete ordered page matched both sets of IDs and counts. All positions are distinct. A separate query in ISN93 / Lambert 1993 (EPSG:3057), converted with GDAL, agreed with the service’s EPSG:4326 points within 0.001 m. Field accuracy is unspecified.

- `OBJECTID` identifies entries within the release. `TEG` gives 37 tree labels. Trjálundur describes a grove and appears in a note.
- `FLOKKUR` gives a selection category on 36 entries. This field describes recognition, never current condition. `HEIMILD` credits Skógræktarfélag Reykjavíkur or Borgarskógar on 29 entries.
- `AR` has no verified date meaning. Planting year, observation date, measurements and street labels remain unknown.
