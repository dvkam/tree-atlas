# Bloomington, Indiana

The City of Bloomington Parks Department maintains the [TreeKeeper Inventory](https://data.bloomington.in.gov/d/ndfd-h5qf). Its GIS Department republishes it under the [Open Data Commons PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/). Tree Atlas selects and adapts fields from that city distribution.

## Acquisition and checks

The [catalogue](https://data.bloomington.in.gov/api/views/ndfd-h5qf.json) identifies the city, licence and unique `site_id`. On 27 December 2026 the [Socrata service](https://data.bloomington.in.gov/resource/ndfd-h5qf.json) returned **31,137 distinct IDs** in two pages ordered numerically. Both revision timestamps and the counts of rows, distinct keys and points agreed before and after retrieval. Each ID is scoped to the release. All records had GeoJSON points, with 31,133 distinct longitude and latitude pairs inside the local bounds. The catalogue supplies no survey datum, position accuracy or observation date.

## Reading the inventory

- The source supplies common names and some park names. It has no scientific or street name field. The atlas omits `N/A` and `No Value` park labels. A park name can identify a trail, cemetery or another site.
- The species field includes 5,550 vacant sites and 740 stumps. They stay searchable by category. The condition field separately reports 591 removals. These groups overlap. A nonempty condition on a vacant site or stump may describe its previous tree.
- Only `Removed` maps to removal. A `Dead` condition alone does not establish removal. Vacant sites, stumps, removals and generic unknown names are excluded from species suggestions. There are 24,418 retained common names.
- The catalogue describes `dbh` as a diameter at base height and gives no unit. Tree Atlas omits that value because its measurement height and unit remain unclear.
