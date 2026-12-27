"""Public trees in Melbourne. Read the one complete Opendatasoft export."""

import csv
import io
from . import CC_BY, annotate_shared, data, fetch, require, stage, tree

HOST = "https://data.melbourne.vic.gov.au"
SLUG = "trees-with-species-and-dimensions-urban-forest"
URL = HOST + "/api/explore/v2.1/catalog/datasets/" + SLUG
FIELDS = "com_id,common_name,scientific_name,diameter_breast_height,year_planted,age_description,precinct,located_in,latitude,longitude"
EXPORT = URL + "/exports/csv?select=" + FIELDS + "&order_by=com_id&delimiter=%3B"


def meta(log):
    r = data(log, URL)
    summary = r["metas"]["default"]
    fields = {f["name"]: f for f in r["fields"]}
    require(summary["license_url"] == CC_BY["licenceUrl"] + "legalcode"
            and "2003" in fields["year_planted"]["description"] and not fields["diameter_breast_height"]["description"]
            and "unique asset ID" in fields["com_id"]["description"], "Review Melbourne terms and fields")
    return summary["records_count"], summary["modified"], summary["data_processed"]


def record(row):
    key, common, scientific, _, year, age, precinct, kind, lat, lon = row
    require(key.isdigit() and kind in ("Park", "Street"), "Unexpected Melbourne location or key")
    notes = []
    if "Ÿ??" in common or "Ÿ??" in scientific:
        notes.append("Some characters in the source name appear corrupted. Original spelling retained.")
    if common.lower() in ("-", "various", "n/a"):
        notes.append(f"The common name field reads {common}. Only the scientific name is shown.")
        common = None
    elif common.lower() == "unknown":
        common = None
    if scientific.lower() == "unknown":
        scientific = None
    if age == "Planter box":
        notes.append("The source records Planter box in the age field.")
        age = None
    planted = int(year)
    if planted < 2003:
        notes.append("The year before 2003 can describe an inventory entry. Planting year unknown.")
        planted = None
    require(planted is None or planted <= 2026, "Review Melbourne planting year")
    return tree(key, float(lon), float(lat), scientific=scientific, common=common, tag=key,
                age=age, location=f"{precinct} · {kind}", plantingYear=planted, notes=notes)


def acquire(root, compressed=False):
    log = []
    before = meta(log)
    raw = fetch(log, EXPORT)
    reader = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), delimiter=";", strict=True)
    require(next(reader) == FIELDS.split(","), "Unexpected Melbourne CSV")
    features = [record(row) for row in reader]
    require(before == meta(log) and before[0] > 75000, "Melbourne catalogue changed")
    annotate_shared(features)
    return stage(
        root, "melbourne", features, before[0], (144.85, -37.9, 145.05, -37.7), log,
        compressed=compressed, targetId="wup2025-au-1634", city="Melbourne", country="Australia",
        aliases=["City of Melbourne"], scope="full", **CC_BY,
        url=HOST + "/explore/dataset/" + SLUG + "/information/",
        attribution="City of Melbourne, Trees, with species and dimensions (Urban Forest). Adapted by Tree Atlas.",
        coverage=("Street and park records maintained by the City of Melbourne. This collection covers only part "
                  "of metropolitan Melbourne. Earlier inventory years are omitted and age classes may be imprecise."),
        identity="City of Melbourne com_id used as the release key and searchable tag.",
        coordinateReferenceSystem="Published longitude and latitude fields in geographic degrees.",
        sourceUpdatedAt=before[1][:10],
        transformations=("Verify the complete CSV length against catalogue totals before and after the export. "
                         "Keep year_planted from 2003 onward. Omit unlabelled diameter units. Exclude Planter box "
                         "from age classes. Keep damaged source labels with notes. Omit unknown name placeholders."),
    )
