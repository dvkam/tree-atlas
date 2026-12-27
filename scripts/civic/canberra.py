"""ACT Government tree assets. No third-party dependencies."""

import csv
import io
import re
from collections import Counter
from datetime import datetime, timezone
from urllib.parse import quote

from . import CC_BY, data, fetch, require, stage, text, tree

HOST = "https://www.data.act.gov.au"
VIEW = HOST + "/api/views/9qch-rvqr.json"
SERVICE = HOST + "/resource/9qch-rvqr."
FIELDS = ["asset_id", "asset_sub_type", "botanical_name", "suburb", "operational_state", "the_geom"]
GROUPS = {"LANEWAY TREE", "MEDIAN TREE", "OPEN SPACE TREE", "RESERVE TREE", "STREET TREE"}
PAGE = 25000


def meta(log):
    r = data(log, VIEW)
    require(r["name"] == "ACTGOV Tree Assets" and r["attribution"] == "© Australian Capital Territory"
            and r["license"]["name"] == "Creative Commons Attribution 4.0 International"
            and "creativecommons.org/licenses/by/4.0/" in r["license"]["termsLink"],
            "Review ACT licence and attribution")
    query = "count(*),count(distinct asset_id),count(distinct the_geom),count(the_geom)"
    total, = data(log, SERVICE + "json?$select=" + quote(query, safe="*(),"))
    size = int(total["count"])
    require(size == int(total["count_distinct_asset_id"]) == int(total["count_the_geom"])
            and size > 700000, "Review ACT key uniqueness, completeness or geometry")
    return size, int(total["count_distinct_the_geom"]), r["rowsUpdatedAt"]


def record(row):
    key, group, scientific, suburb, state, geom = row
    require(key and group in GROUPS and state in ("ACTIVE", "IN CONSOLIDATION", ""), f"Review ACT asset {row}")
    point = re.fullmatch(r"POINT \((\d+\.\d+) (-\d+\.\d+)\)", geom)
    require(point, f"Unexpected ACT asset geometry for {key}")
    notes = []
    if scientific == "Unknown sp.":
        scientific = None
        notes.append("The source botanical name is Unknown sp.")
    return tree(key, float(point[1]), float(point[2]), scientific=scientific, tag=key, location=text(suburb),
                notes=notes, **({"sourceStatus": state} if state else {}))


def pages(log, before, audit):
    size, distinct, _ = before
    previous = ""
    counts = Counter()
    seen = set()
    for offset in range(0, size, PAGE):
        url = SERVICE + "csv?$select=" + ",".join(FIELDS) + f"&$order=asset_id&$limit={PAGE}&$offset={offset}"
        raw = fetch(log, url).decode("utf-8-sig")
        reader = csv.reader(io.StringIO(raw, newline=""), strict=True)
        require(next(reader) == FIELDS, "ACT column mismatch")
        n = 0
        for row in reader:
            n += 1
            require(previous < row[0], f"ACT assets out of order after {previous}")
            previous = row[0]
            counts[row[1]] += 1
            feature = record(row)
            seen.add(tuple(feature["geometry"]["coordinates"]))
            yield feature
        require(n == min(size - offset, PAGE), "Truncated ACT page")
        print(f"ACT {offset+n:,}/{size:,}", flush=True)
    require(len(seen) == distinct and meta(log) == before, "ACT snapshot changed or points lost precision")
    audit.update(counts)


def acquire(root, compressed=False):
    log = []
    before = meta(log)
    counts = {}
    return stage(
        root, "canberra", pages(log, before, counts), before[0], (148.7, -35.95, 149.42, -35.05), log,
        compressed=compressed, city="Canberra (ACT)", country="Australia",
        aliases=["Canberra", "Australian Capital Territory"], scope="full", **CC_BY,
        url=HOST + "/Environment/ACTGOV-Tree-Assets/9qch-rvqr",
        attribution="© Australian Capital Territory. ACTGOV Tree Assets. Adapted by Tree Atlas.",
        coverage=("Canberra and the wider Australian Capital Territory. Tree assets managed or owned by City Services "
                  "and Parks and Conservation Service include sites without a recorded botanical name. "
                  "Private, federal and other government trees may be missing."),
        identity="asset_id. Unique across this acquisition and used as a searchable tag. Release only.",
        coordinateReferenceSystem="Socrata the_geom points in WGS 84 longitude and latitude. No repositioning.",
        sourceUpdatedAt=datetime.fromtimestamp(before[2], timezone.utc).date().isoformat(),
        assetCategories=counts,
        transformations=("Order by asset_id. Check every page length, strictly increasing keys, source totals, "
                         "distinct positions and rowsUpdatedAt before and after paging. Keep suburb, operational "
                         "state as supplied, and botanical_name except Unknown sp., with a note. No assumptions "
                         "about tree survival or planting date. Omit street descriptions and addresses."),
    )
