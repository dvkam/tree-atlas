# Dublin City · Baile Átha Cliath

[Dublin City Council’s Tree DCC](https://data.gov.ie/dataset/tree-dcc) offers a [2024 Shapefile archive](https://data.smartdublin.ie/dataset/9db57181-c6e7-4069-b9ec-d7d316ace784/resource/1ad731c9-4377-43c8-9d7f-942723a9e3cf/download/tree.shapefile.zip). The 27 December 2026 download contains 15,814 points at 15,807 distinct positions and 97 polygons. All 15,911 entries remain searchable. The polygons have no point markers. The separately published CSV has different references and counts, so the [adapter](../../scripts/civic/europe.py) reads the Shapefile on its own.

## Reading the rows

- The release ID combines the layer and `Ref`. Both entries labelled `05XR` occupy the same point and have row numbers appended to their IDs. They may describe the same tree. Searching for the reference finds both.
- `Count` may describe groups, contain multiple values or be missing. There are also 169 zero counts. Treat totals as council records. There are 15,698 records with a species label, which can be a cultivar or genus.
- Stem diameter classes retain the source measurement height where explicitly labelled at 1.5 m. Height and crown spread retain their metre classes. For example, `0027` gives 15–20 m height and 9–12 m crown diameter. Twenty-one inspection dates after the April 2024 extract are recorded as warnings.
- Staff, free-text tags, addresses and risk assessments are omitted. Retained labels are ASCII, so interpretation does not depend on resolving the character encoding of unrelated fields.

## Position checks

The archive has no projection file. Irish Transverse Mercator (EPSG:2157) is inferred from the metre coordinates. Transforming them to WGS 84 places over 800 St Annes Park records and all 24 Griffith Park records in the expected vicinity. A point labelled Harold Cross Park appears elsewhere and carries a warning. The checks cannot establish the projection of each individual record.

The [national catalogue](https://data.gov.ie/api/3/action/package_show?id=tree-dcc) identifies [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep Dublin City Council’s credit and the description of changes in [NOTICE](../../NOTICE).
