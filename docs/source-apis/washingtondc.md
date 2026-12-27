# Washington, D.C. · DDOT street-tree sites

[Urban Forestry Street Trees](https://www.arcgis.com/home/item.html?id=f6c3c04113944f23a7993f2e603abaf2) is published by the District Department of Transportation via Open Data DC. On 27 December 2026 [layer 23](https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Urban_Tree_Canopy/MapServer/23) supplied 224,636 site records, including 224,634 points at 224,048 positions. The two records without points remain searchable.

## Reading the rows

- `TBOX_STAT` describes tree boxes. The layer includes 199,805 entries labelled `Plant`, 12,382 `Retired`, 4,668 `Proposed` and 2,783 `Open`, plus conflicts, construction and other statuses. These figures cannot establish how many trees are alive.
- Each `OBJECTID` is used once within this release. The searchable `FACILITYID` is a site label. For example, `14875-165-3001-0436-000` identifies an entry for sugar maple in Ward 1. Ward and scientific or common name searches include rows without a facility ID.
- The [adapter](../../scripts/civic/arcgis.py) excludes placeholders such as `Other (See Notes)` from names. The 38 rows marked `No Tree` retain that label as a note. It omits free text, photographs, addresses and dates. It preserves 1,512 distant Maryland points as published, with warnings that they are outside the city view.

## Acquisition

The service returns WGS 84 point coordinates with `outSR=4326`. The adapter verifies sorted pages of up to 2,000 features against the full object-ID set. It compares both the ID set and the server total before and after acquisition. A change to attributes alone could go undetected.

The dataset is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Retain DDOT’s credit and the notice of adaptation in [NOTICE](../../NOTICE).
