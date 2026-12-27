"""Audit staged civic records against the signed-off crosswalk without making network calls."""

import argparse
import csv
import gzip
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from . import require

INDEX = Path(__file__).with_name("crosswalk.csv")
STATS = ("count", "locatedCount", "distinctPositions", "namedCount")


def stream_features(path, sha256):
    """Read stage()'s compact GeoJSON in bounded chunks. Hash all plain bytes, including punctuation."""
    opening = b'{"type":"FeatureCollection","features":['
    prefix = b'{"type":"Feature",'
    delimiter = b',' + prefix
    digest = hashlib.sha256()
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rb") as stream:
        first = stream.read(len(opening) + len(prefix))
        require(first == opening + prefix, f"Unexpected feature header in {path}")
        digest.update(first)
        pending = b""
        while block := stream.read(1 << 20):
            digest.update(block)
            *complete, pending = (pending + block).split(delimiter)
            require(len(pending) < (2 << 20), f"Oversize feature in {path}")
            for part in complete:
                yield json.loads(prefix + part)
        require(pending.endswith(b"]}"), f"Unexpected end in {path}")
        yield json.loads(prefix + pending[:-2])
    require(digest.hexdigest() == sha256, f"SHA-256 mismatch in {path}")


def verify(root, row, organisms):
    key = row["id"]
    source, = json.loads((root / (key + "-provenance.json")).read_bytes())["sources"]
    require(key == source["id"] and row["city"] == source["city"] and row["country"] == source["country"]
            and row["source"] == source["url"] and row["targetId"] == source.get("targetId", row["targetId"]),
            f"Crosswalk changed for {key}")
    require(source["url"].startswith("https://") and source["licenceUrl"].startswith("https://")
            and all(source[k] for k in ("licence", "attribution", "identity", "coverage", "coordinateReferenceSystem",
                                         "transformations", "retrievedAt", "requests"))
            and source["scope"] in ("study", "full"), f"Review provenance for {key}")
    for request in source["requests"]:
        require(request["url"].startswith("https://") and request["retrievedAt"] and request["bytes"] > 0
                and re.fullmatch("[a-f0-9]{64}", request["sha256"]), f"Invalid download evidence for {key}")
    digest = source["sha256"]
    require(source["file"] == f"{key}-{digest[:16]}.json", f"Review filename for {key}")
    path = root / source["file"]
    if not path.exists():
        path = path.with_suffix(".json.gz")
    ids, points = set(), set()
    named = located = 0
    for feature in stream_features(path, digest):
        record = feature["properties"]["atlas"]
        identity = record["sourceId"]
        require(isinstance(identity, str) and identity.strip() and identity not in ids
                and record["idScope"] == "release", f"Invalid {key} release identity {identity}")
        ids.add(identity)
        named += bool(record["scientificName"] or record["commonName"])
        location = feature["geometry"]
        if location is not None:
            x, y = location["coordinates"]
            require(location["type"] == "Point" and -180 <= x <= 180 and -90 <= y <= 90, f"Invalid {key} point")
            located += 1
            points.add((x, y))
    if source["country"] == "India":
        require(organisms.isdisjoint(ids), f"Repeated SeasonWatch registrations at {key}")
        organisms.update(ids)
    data = dict(zip(STATS, (len(ids), located, len(points), named), strict=True))
    require(all(v == source[k] == int(row[k]) for k, v in data.items()), f"Review {key} totals {data}")
    require([min(points)[0], min(y for _, y in points), max(points)[0], max(y for _, y in points)] == source["bbox"],
            f"Review {key} extent")
    return data


def audit(root, selected=None):
    with INDEX.open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))
    keys = {row["id"] for row in rows}
    require(len(keys) == len(rows) == len({row["targetId"] for row in rows}), "Crosswalk contains duplicates")
    require(not selected or keys.issuperset(selected), "Unknown source in selection")
    totals, organisms = Counter(), set()
    for row in rows:
        if selected and row["id"] not in selected:
            continue
        totals.update(verify(root, row, organisms))
        totals["inventories"] += 1
    print(json.dumps(totals, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--only", nargs="+", help="Individual civic IDs to check, e.g. rome newdelhi")
    options = parser.parse_args()
    audit(options.root, options.only)
