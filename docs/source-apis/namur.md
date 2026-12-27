# Namur

Ville de Namur publishes [Inventaire des arbres sur le domaine public](https://data.namur.be/explore/dataset/namur-arbres/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The ongoing survey covers public land and can include remarkable trees on private land. Tree Atlas selects and adapts fields. It omits photos, remarks, owner information and house numbers.

## Acquisition and checks

The [27 December 2026 acquisition](../../public/data/releases/namur-f2cddbe5adb083eb/provenance.json) includes **12,261 records**, all located. The downloader checks the [catalogue](https://data.namur.be/api/explore/v2.1/catalog/datasets/namur-arbres) licence, processing timestamps and record count on either side of the CSV export. Each `geo_point_2d` pair in latitude, longitude order agrees with its GeoJSON `geo_shape` point in longitude, latitude order. There are 12,234 distinct positions. Positioning accuracy is unknown.

- `identifiant` is unique within this release. `rue_nom` and `acom_nom_m` give street or site and locality.
- `nom_vernaculaire` and `nom_latin` supply names, with `genre` as a fallback for a missing Latin label. There are 876 records without names. `stade_dev` gives a developmental stage.
- For 710 records `annee_plantation` agrees with `date_plantation`. Observation is the latest dated measurement from `mesur1_date` and `mesur2_date` for 8,886 records. Record 8516 has a measurement before its reported planting date, so the atlas leaves the observation unknown and notes the conflict.
- Four rows say `Abattu: Non`. Condition remains unknown. The catalogue gives the height above ground for girth measurement but does not confirm the units of the measured values.
