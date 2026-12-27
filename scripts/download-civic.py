"""Acquire civic sources into an isolated input directory for scripts/prepare.ts."""

import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile

from civic import arcgis, canberra, europe, melbourne, montreal, seasonwatch, socrata, warsaw
from civic import require

SOURCES = {
    "canberra": canberra.acquire,
    "dublin": europe.dublin,
    "ottawa": arcgis.ottawa,
    "washingtondc": arcgis.washingtondc,
    "warsawregister": warsaw.acquire,
    "melbourne": melbourne.acquire,
    "austin": socrata.austin,
    "calgary": socrata.calgary,
    "montreal": montreal.acquire,
}
CAPITALS = ("canberra", "dublin", "newdelhi", "ottawa", "rome", "warsawregister", "washingtondc")
ALL = (*SOURCES, *europe.REGIONS, *seasonwatch.CENTERS)
MILLION = tuple(key for key in ALL if key not in CAPITALS)


def acquire(root, selected, compressed=False, verify_water=False):
    selected = [k for entry in selected for k in (seasonwatch.CENTERS if entry == "seasonwatch" else [entry])]
    require(selected and len(selected) == len(set(selected)) and set(selected) <= set(ALL),
            "Empty, repeated or unknown source")
    studies = set(selected) & seasonwatch.CENTERS.keys()
    root.mkdir(exist_ok=True, parents=True)
    records = []
    for key in selected:
        if key in studies:
            continue
        elif key in europe.REGIONS:
            records.append(europe.italy(root, key, compressed))
        else:
            records.append(SOURCES[key](root, compressed))
    if studies:
        records.extend(seasonwatch.acquire(root, compressed, verify_water, only=studies))
    require(len(records) == len(selected) and {s["id"] for s in records} == set(selected), "Source set mismatch")
    with NamedTemporaryFile(dir=root, delete=False) as temp:
        temp.write(json.dumps({"sources": records}, ensure_ascii=False, indent=2).encode())
    Path(temp.name).replace(root / "civic-provenance.json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1] / "data/raw")
    parser.add_argument("--gzip", action="store_true", help="Compress for transport. Decompress before using prepare.ts.")
    parser.add_argument("--verify-water", action="store_true", help="Repeat the signed-off 2021 WorldCover checks from source tiles.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--only", choices=[*ALL, "seasonwatch"], nargs="+", metavar="ID",
                       help="Select inventory IDs or seasonwatch for all Indian circles. The default downloads all.")
    group.add_argument("--capitals", action="store_true", help="Download only the seven national capitals.")
    group.add_argument("--million", action="store_true", help="Download only additional million-plus cities.")
    args = parser.parse_args()
    keys = CAPITALS if args.capitals else MILLION if args.million else args.only or ALL
    acquire(args.root, keys, args.gzip, args.verify_water)
