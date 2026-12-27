"""Reduce local harvest metadata into the small public receipt ledger."""

import argparse
import csv
import gzip
import json
from collections import Counter
from pathlib import Path


def make_receipts(folders, dest):
    rows = []
    for index, folder in enumerate(folders):
        omit = Counter(
            r["targetId"]
            for name in ("exclusions.json", "sensitivity.json")
            for r in json.loads((folder / name).read_text(encoding="utf-8"))
        )
        seen = set()
        for path in sorted((folder / "samples").glob("*.json.gz")):
            s = json.loads(gzip.decompress(path.read_bytes()))
            key = s["targetId"]
            if key in seen:
                raise ValueError(f"{folder}: multiple selected windows for {key}")
            seen.add(key)
            row = {
                k: s[k] for k in ["targetId", "timestamp", "retrievedAt", "sourceSha256", "radius"]
            }
            row.update(
                stage="primary" if index == 0 else "secondary",
                longitude=s["center"][0],
                latitude=s["center"][1],
                initialRadius=s["queries"][0][0],
                seen=s["allTreeNodes"],
                snapshotRows=len(s["rows"]),
                afterReview=len(s["rows"]) - omit[key],
            )
            if not 0 <= row["afterReview"] <= row["snapshotRows"] <= row["seen"]:
                raise ValueError(f"{path}: inconsistent record counts")
            rows.append(row)
        if not seen or omit.keys() - seen:
            raise ValueError(f"{folder}: missing snapshots")
    if not rows:
        raise ValueError("No samples")
    with dest.open("x", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--followup", type=Path, help="Optional second pass")
    args = parser.parse_args()
    make_receipts([args.root] + ([args.followup] if args.followup else []), args.destination)
