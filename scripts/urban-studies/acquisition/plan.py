"""Plan discrete urban tree studies using reviewed reference points."""

import argparse
import json
import math
from pathlib import Path

ROOT = Path(__file__).parent.resolve()


def distance(x, y, a, b):
    # Overpass uses spherical distance. Allow a small numerical tolerance on ingestion.
    lat, _lon, dy, dx = map(math.radians, [y, x, b - y, a - x])
    hav = math.sin(dy / 2) ** 2 + math.cos(lat) * math.cos(lat + dy) * math.sin(dx / 2) ** 2
    return 12742000 * math.asin(math.sqrt(min(1, hav)))


# Shorter, non-expanding radii at small jurisdictions, river crossings and
# closely adjacent urban areas. No claim to identify a municipal boundary.
SHORT = {
    "ad-63": 2000,
    "cd-1854": 2000,
    "cf-564": 1500,
    "cg-554": 2000,
    "cy-434": 900,
    "gi-2607": 650,
    "hk-11540": 2000,
    "hk-11566": 2000,
    "il-2488": 800,
    "la-326": 1000,
    "li-72": 950,
    "ls-107": 1100,
    "mc-4867": 250,
    "mf-219": 1200,
    "mo-11460": 1000,
    "mt-78": 800,
    "mx-488": 2000,
    "mx-5188": 1500,
    "my-2974": 1000,
    "ps-1402": 500,
    "ps-438": 2000,
    "py-202": 1000,
    "sk-80": 2000,
    "sm-80": 1200,
    "sx-907": 1500,
    "td-407": 1500,
    "va-4156": 200,
}


def load(path):
    roster = json.loads(path.read_text())
    extra = path.with_name("supplement.json")
    if extra.exists() and path.name == "targets.json":
        roster.extend(json.loads(extra.read_text()))
    if len({t["id"] for t in roster}) != len(roster):
        raise ValueError("Duplicate target ID")
    return roster


def make(roster):
    roster = sorted(roster, key=lambda row: row["id"])
    windows = {}
    for t in roster:
        key = t["id"]
        r = SHORT.get(key.removeprefix("wup2025-"))
        windows[key] = {"radius": r or 2000, "wider": r is None}
    # Apply a radius cap before querying any reference points closer than
    # their combined maximum reach. Keep a margin for spherical rounding.
    for i, a in enumerate(roster):
        for b in roster[i + 1 :]:
            sep = distance(a["longitude"], a["latitude"], b["longitude"], b["latitude"])
            x, y = windows[a["id"]], windows[b["id"]]
            if sep > sum(5000 if s["wider"] else s["radius"] for s in (x, y)) + 15:
                continue
            if sep < 220:
                raise ValueError(f"Coincident centres require review: {a['id']} and {b['id']}")
            for s in (x, y):
                s["wider"] = False
                s["radius"] = min(s["radius"], int(sep * 0.49))
    return windows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--roster", type=Path, default=ROOT.parent / "scope" / "targets.json")
    opts = parser.parse_args()
    roster = load(opts.roster)
    windows = make(roster)
    for t in roster:
        key = t["id"]
        if not windows[key]["wider"]:
            print(key, t["name"], t["longitude"], t["latitude"], windows[key]["radius"])
