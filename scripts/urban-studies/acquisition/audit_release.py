"""Offline cross-check of the reviewed ODbL database against acquisition receipts."""

import argparse
import csv
import gzip
import json
import re
from pathlib import Path

from acquire import ROOT, digest
from audit import check, verify
from query import url


def inspect_release(database, receipts):
    with receipts.open(encoding="utf-8", newline="") as stream:
        index = {}
        stages = set()
        for row in csv.DictReader(stream):
            item_key = (row["targetId"], row["stage"])
            check(item_key not in stages, "Repeated receipt for a target and stage")
            stages.add(item_key)
            check(row["stage"] in ("primary", "secondary", "additional"), "Unsupported study stage")
            check(
                0 <= int(row["afterReview"]) <= int(row["snapshotRows"]) <= int(row["seen"]),
                "Invalid review totals",
            )
            index[row["targetId"], row["sourceSha256"], row["retrievedAt"]] = row
    releases = json.loads((database / "index.json").read_text())
    ids = set()
    locations = set()
    targets = set()
    check(len(releases) > 0, "Empty release")
    for item in releases:
        key = item["targetId"]
        check(key not in targets, f"{key} repeated target")
        targets.add(key)
        check(re.fullmatch("[a-z0-9-]+", item["id"]), f"{key} invalid release name")
        payload = (database / (item["id"] + ".json.gz")).read_bytes()
        check(digest(payload) == item["sha256"], f"{key} checksum mismatch")
        sample = json.loads(gzip.decompress(payload))
        event = index.get((key, sample["sourceSha256"], sample["retrievedAt"]))
        check(event is not None, f"{key} missing receipt")
        check(
            sample["retrievedAt"] == event["retrievedAt"]
            and sample["timestamp"] == event["timestamp"],
            f"{key} timestamp mismatch",
        )
        x, y = item["center"]
        check(
            [x, y] == [float(event["longitude"]), float(event["latitude"])], f"{key} wrong centre"
        )
        target = {
            "id": key,
            "longitude": x,
            "latitude": y,
            "name": item["city"],
            "iso2": None,
            "capital": None,
            "over_million": None,
        }
        first = sample["queries"][0][0]
        check(
            first == int(event["initialRadius"])
            and sample["radius"] == int(event["radius"])
            and 0 < first <= 8000,
            f"{key} wrong window",
        )
        check(sample["allTreeNodes"] == int(event["seen"]), f"{key} incompatible node count")
        check(
            len(sample["rows"]) == int(event["afterReview"]) and sample["rows"],
            f"{key} review count mismatch",
        )
        reviewed_count = len(sample["excluded"].get("individualReview", []))
        check(
            len(sample["rows"]) + reviewed_count == int(event["snapshotRows"]),
            f"{key} automatic review count mismatch",
        )
        wider = sample["source"] == url(y, x, first, True)
        if event["stage"] == "secondary":
            check(first in (2000, 5000, 8000) and not wider, f"{key} invalid secondary acquisition")
        else:
            check(first <= 5000, f"{key} invalid primary acquisition")
        info = verify(
            sample,
            target,
            {"radius": first, "wider": wider},
            ids,
            locations,
            reviewed=True,
        )
        check(info["retained"] + info["excluded"] == info["seen"], f"{key} inconsistent counts")
    return len(targets), len(locations)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database", type=Path, default=ROOT.parents[2] / "data" / "community-maps" / "world"
    )
    parser.add_argument("--receipts", type=Path, default=ROOT / "receipts.csv")
    args = parser.parse_args()
    count, positions = inspect_release(args.database, args.receipts)
    print(f"Verified {count} released samples and {positions:,} unique positions.")
