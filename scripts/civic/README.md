# Civic inventories and volunteer studies

The [crosswalk](crosswalk.csv) links the 27 December 2026 selections to 54 World Urbanization Prospects 2025 roster entries. Seven are national capitals. The other 47 have over a million residents by the roster’s population measure. Ten sources are public bodies’ inventories or register selections. The 44 Indian study areas share one SeasonWatch archive.

The snapshots contain 1,690,221 records, of which 1,690,064 have a point and 1,415,043 a scientific or common name. There are 1,679,688 distinct displayed positions summed by inventory. A planting site, register entry or volunteer registration can represent multiple trees, a former tree or a duplicate. Consult each city’s [source notes](../../docs/source-apis/) and [NOTICE](../../NOTICE) for scope, attribution and reuse terms.

## Acquire and check

Run from the repository root with Python 3.11 or newer. The reviewed environment used Python 3.12.14, pyproj 3.8.0 and GDAL 3.10.3. Dublin and SeasonWatch use pyproj. Dublin and Italy require `ogr2ogr` with ESRI Shapefile and XLS support respectively. Rechecking land cover uses `gdal_translate` with HTTP range support. The remaining acquisitions and offline tests use the Python standard library.

```sh
PYTHONPATH=scripts python3 -m unittest civic.test_civic
python3 scripts/download-civic.py --root .tmp/civic
PYTHONPATH=scripts python3 -m civic.audit .tmp/civic
```

The downloader writes one GeoJSON FeatureCollection and one provenance document per source. Its final `civic-provenance.json` lists the sources requested by that invocation. Use a fresh directory, particularly for a subset. Plain GeoJSON requires roughly 809 MB. Pass `--gzip` for transfer or audit in less space. Decompress before using the atlas preparation script. The SHA-256 digest and byte count in staging refer to plain JSON.

```sh
python3 scripts/download-civic.py --only dublin rome --root .tmp/civic-small --gzip
PYTHONPATH=scripts python3 -m civic.audit .tmp/civic-small --only dublin rome
python3 scripts/download-civic.py --only seasonwatch --root .tmp/civic-india --verify-water
```

The `seasonwatch` acquisition always checks the full set of 44 study areas for duplicate IDs. Use individual IDs such as `newdelhi` to audit a subset. The offline audit verifies source documentation fields, digests, release IDs, point bounds and all four snapshot counts in the crosswalk. Live services change. Inspect differences before updating counts, source notes or attribution. The downloader stops on changed licence evidence, unreviewed archive hashes and incomplete responses. Snapshot comparisons on live sources can miss attribute changes that leave IDs and totals unchanged.

## Selection boundaries

- `full` includes the referenced source’s rows, including unlocated rows where applicable. A full export can cover only selected sites in a city. `study` identifies a geographic, register, category or research selection.
- Washington’s `viewBounds` specify the opening extent. Preserve the full published bounds separately for search and reporting.
- [SeasonWatch centres](seasonwatch.json) use roster longitude and latitude, checked against GeoNames. Positions must fall more than 10 m inside the 10 km search circle. Registrations from the 110 m precision class are excluded. Existing ward-study rectangles are excluded. See [the archive reader](phenology.py) for exact identities and licence checks.
- [WorldCover evidence](seasonwatch-water.json) contains point-set and raster-window hashes. All 25 cells around a point must be permanent water to withhold its marker. This caught 20 positions representing 58 registrations. A land or shoreline classification does not confirm the exact location of a tree. The optional recheck reads only the needed windows and compares full-resolution class bytes.
- Source records retain original geographic coordinates or documented coordinate conversions. Coincident points may represent different observations. No jitter, interpolation or inferred tree locations are added.
