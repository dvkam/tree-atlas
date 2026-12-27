"""Verify retained community extracts independently of the changing live endpoint."""

import argparse
import csv
import gzip
import itertools
import json
import re
from collections import Counter
from datetime import datetime
from pathlib import Path

from acquire import COLS, CREDIT, LICENSE, LOCAL, ROOT, compact, digest, label
from plan import distance, load, make
from query import MAX_NODES, url


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(sample, target, limits, ids, locations, reviewed=False):
    key = target["id"]
    center = [target["longitude"], target["latitude"]]
    check(
        sample["targetId"] == key and sample["center"] == center,
        f"{key} wrong target or reference point",
    )
    check(
        sample["license"] == LICENSE and sample["attribution"] == CREDIT,
        f"{key} missing attribution",
    )
    check(sample["columns"] == COLS, f"{key} column mismatch")
    check(
        datetime.fromisoformat(sample["timestamp"])
        <= datetime.fromisoformat(sample["retrievedAt"]),
        f"{key} unexpected source or retrieval time",
    )
    check(
        sample["source"] == url(center[1], center[0], limits["radius"], limits["wider"]),
        f"{key} query mismatch",
    )
    check(re.fullmatch("[a-f0-9]{64}", sample["sourceSha256"]), f"{key} invalid source digest")
    queries = sample["queries"]
    r = limits["radius"]
    for i, (tested, count) in enumerate(queries):
        check(tested == r and type(count) == int and count >= 0, f"{key} invalid count or radius")
        if i == 0 and count < 25 and limits["wider"]:
            r = 5000
        elif count > MAX_NODES and r > 250:
            r = min(r, limits["radius"]) // 2
        else:
            check(i == len(queries) - 1, f"{key} unnecessary radius")
    check(
        queries[-1] == [sample["radius"], sample["allTreeNodes"]] and r == sample["radius"],
        f"{key} missing final counts",
    )
    check(sample["allTreeNodes"] <= MAX_NODES, f"{key} exceeds maximum nodes")
    exclusions = sample["excluded"]
    known = {"duplicatePosition", "lifecycle", "access"}
    if reviewed:
        known.add("individualReview")
        notes = sample.get("review", {})
        check(
            set(notes) == set(exclusions.get("individualReview", []))
            and all(isinstance(reason, str) and reason.strip() for reason in notes.values()),
            f"{key} incomplete review reasons",
        )
    check(
        set(exclusions) <= known,
        f"{key} unrecognized exclusion",
    )
    bad = [i for v in exclusions.values() for i in v]
    check(
        len(bad) == len(set(bad)) and all(re.fullmatch("[1-9][0-9]*", v) for v in bad),
        f"{key} duplicate or malformed excluded IDs",
    )
    check(len(sample["rows"]) + len(bad) == sample["allTreeNodes"], f"{key} exclusions mismatch")
    check(not ids.intersection(bad), f"{key} shared excluded nodes")
    ids.update(bad)
    last = 0
    geographic = []
    taxa = Counter()
    for node, v, x, y, s, g, n, ref, local in sample["rows"]:
        check(
            re.fullmatch("[1-9][0-9]*", node) and int(node) > last and node not in ids,
            f"{key} duplicate or out of order node {node}",
        )
        check(type(v) == int and v > 0, f"{key} invalid node version")
        check(
            -180 <= x <= 180 and -90 <= y <= 90 and (x, y) not in locations and (x, y) != (0, 0),
            f"{key} duplicate or invalid location {node}",
        )
        d = distance(*center, x, y)
        check(d <= r * 1.001 + 1, f"{key} point {node} outside {r} m")
        geographic.append(d)
        check(
            all(val == label(val) for val in (s, g, n)) and ref == label(ref, True),
            f"{key} unexpected label {node}",
        )
        check(
            type(local) == dict
            and all(LOCAL.fullmatch(k) and val and val == label(val) for k, val in local.items()),
            f"{key} unexpected tags {node}",
        )
        ids.add(node)
        last = int(node)
        locations.add((x, y))
        taxa["species"] += int(bool(s))
        taxa["mixedSpecies"] += int(bool(s and ("+" in s or ";" in s)))
        taxa["genus"] += int(bool(g))
        taxa["local"] += int(bool(local))
        taxa["name"] += int(bool(n))
        taxa["ref"] += int(bool(ref))
        taxa["unlabeled"] += int(not (s or g or n or local))
    return dict(
        id=key,
        city=target["name"],
        iso2=target["iso2"],
        capital=target["capital"],
        overMillion=target["over_million"],
        longitude=center[0],
        latitude=center[1],
        radius=r,
        seen=sample["allTreeNodes"],
        excluded=len(bad),
        retained=len(sample["rows"]),
        closest=round(min(geographic), 2) if geographic else None,
        farthest=round(max(geographic), 2) if geographic else None,
        **{
            name: taxa[name]
            for name in ["species", "mixedSpecies", "genus", "local", "name", "ref", "unlabeled"]
        },
        timestamp=sample["timestamp"],
        retrievedAt=sample["retrievedAt"],
        sourceSha256=sample["sourceSha256"],
    )


def inspect(root, roster, secondary=False):
    windows = make(roster)
    mapping = {r["id"]: r for r in roster}
    log = root / "events.jsonl"
    events = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
    latest = {e["id"]: e for e in events if "sha256" in e}
    check(
        all(b["started"] - a["started"] >= 19.99 for a, b in itertools.pairwise(events)),
        "Too little time between logged calls",
    )
    samples = sorted((root / "samples").glob("*.json.gz"))
    records = []
    ids = set()
    locations = set()
    for f in samples:
        key = f.name.removesuffix(".json.gz")
        payload = f.read_bytes()
        raw = gzip.decompress(payload)
        obj = json.loads(raw)
        check(raw == compact(obj), f"Noncanonical sample {key}")
        limits = windows[key]
        if secondary:
            first = obj["queries"][0][0]
            check(first in (2000, 5000, 8000), f"{key} invalid secondary radius")
            limits = {"radius": first, "wider": False}
        summary = verify(obj, mapping[key], limits, ids, locations)
        summary.update(size=len(payload), sha256=digest(raw), gzipSha256=digest(payload))
        if log.exists():
            evt = latest.get(key, {})
            check(
                all(
                    summary[k] == evt.get(k)
                    for k in ["size", "sha256", "gzipSha256", "sourceSha256"]
                ),
                f"{key} digest mismatch",
            )
            check(
                evt["count"] == summary["retained"] and evt["radius"] == summary["radius"],
                f"{key} metadata mismatch",
            )
            summary["sourceBytes"] = evt["bytes"]
        records.append(summary)
    if log.exists():
        check(set(latest) == {r["id"] for r in records}, "Missing extract")
    return records, events


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--roster", type=Path, default=ROOT.parent / "scope" / "targets.json")
    parser.add_argument("--dir", type=Path, default=ROOT)
    parser.add_argument("--summary", type=Path)
    parser.add_argument(
        "--secondary", action="store_true", help="Verify the separately stored secondary searches."
    )
    opts = parser.parse_args()
    roster = load(opts.roster)
    records, events = inspect(opts.dir, roster, opts.secondary)
    if opts.summary and records:
        with opts.summary.open("w", encoding="utf-8", newline="") as stream:
            writer = csv.DictWriter(stream, records[0].keys())
            writer.writeheader()
            writer.writerows(records)
    print(f"{len(records)} extracts, {sum(bool(r['retained']) for r in records)} with tree points")
    print(
        f"{len(events)} logged requests, {sum(bool(r.get('error')) for r in events)} errors, {sum(r['bytes'] for r in events):,} bytes charged"
    )
    print("Radii in metres", dict(sorted(Counter(r["radius"] for r in records).items())))
    for key in [
        "seen",
        "excluded",
        "retained",
        "species",
        "mixedSpecies",
        "genus",
        "local",
        "name",
        "ref",
        "unlabeled",
        "size",
    ]:
        print(f"{key:16}{sum(r[key] for r in records):>12,}")
    print("Empty:", ", ".join(r["city"] for r in records if not r["retained"]))


if __name__ == "__main__":
    main()
