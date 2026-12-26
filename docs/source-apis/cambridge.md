# Cambridge, Massachusetts trees and planting sites

Cambridge GIS publishes [Street Trees](https://data.cambridgema.gov/d/82zb-7qc9), maintained by Cambridge Public Works, under the [Open Data Commons PDDL](https://opendatacommons.org/licenses/pddl/1-0/). Tree Atlas selects and adapts fields from the [city service](https://data.cambridgema.gov/resource/82zb-7qc9.json). It covers city and state sites, universities and private organizations. This municipality in Middlesex County is separate from the [Boston inventory](boston.md). The two inventories have overlapping extents. No Cambridge position matched a point in Boston release `boston-b7a294ea13106aab`, even with each coordinate rounded to five decimal places. This comparison cannot rule out overlapping surveys or shifted points.

## Acquisition and checks

On 26 December 2026, the [catalogue](https://data.cambridgema.gov/api/views/82zb-7qc9.json) revisions and service totals before and after paging agreed with **43,527 distinct records**. The downloader checks the licence, publisher and definitions of diameter and occupancy.

- Use the text `treeid`, including `H` and `M` prefixes, within this release. `treewellid` repeats, including 8,758 zero values. All records have GeoJSON points in longitude, latitude order, with 42,584 distinct pairs. The service does not document survey accuracy or datum. The atlas omits street numbers and staff fields.
- `sitetype` takes precedence over stale attributes. Of 31,432 records marked `Tree`, five also have removal dates and retain an uncertain status with a note. The other 31,427 indicate a recorded tree. There is no inspection date. Planting and removal dates describe site history.
- The 8,596 retired sites, 97 stumps and other explicit non-tree or proposed sites remain searchable by category. Former or proposed species and diameters are suppressed. Another 2,500 records lack a site type and 20 say `Unknown`. Their reported names remain visible with an occupancy warning. Generic unknown names stay out of species suggestions.
- For recorded trees, the atlas shows 25,945 positive breast-height diameters in inches at approximately 4.5 ft. When multiple trunks are reported, a note gives the trunk count. The source does not establish how the values were averaged. The atlas neither recomputes them nor infers girth.
