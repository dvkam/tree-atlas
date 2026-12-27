"""Small independent ODbL samples of mapped tree nodes near specific urban reference points."""

import argparse
import gzip
import hashlib
import json
import re
import shutil
import time
from collections import defaultdict
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from urllib import error, request

from plan import distance, load, make
from query import MAX_NODES, url

ROOT = Path(__file__).parent.resolve()
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"
CREDIT = "© OpenStreetMap contributors. Selected and adapted by Tree Atlas. ODbL 1.0."
COLS = ["node", "version", "lon", "lat", "species", "genus", "name", "ref", "local"]
LOCAL = re.compile(
    r"(?:(?:species|genus|common_name):[a-z]{2,3}(?:[-_][a-zA-Z0-9]{2,8})*|common_name)$"
)
REDACT = re.compile(
    r"@|(?:https?:|www\.)|[<>]|(?:\+?\d[ \-().]*){9,}|[\x00-\x1f\x7f]", re.IGNORECASE
)
MAX_RESPONSE = 5_000_000
UA = "TreeAtlas/1.0 (OSM tree mapping study)"
MIN_INTERVAL = 20


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def digest(b):
    return hashlib.sha256(b).hexdigest()


def compact(obj):
    return (
        json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    ).encode()


def label(raw, ref=False):
    if not isinstance(raw, str):
        return None
    s = raw.strip()
    if not s or len(s) > (48 if ref else 128) or REDACT.search(s):
        return None
    if ref and not re.fullmatch(r"[\w .:/()#-]+", s):
        return None
    return s


def reject(t):
    if any(
        t.get(k, "").lower() in {"yes", "true", "1"}
        for k in [
            "dead",
            "stump",
            "removed",
            "felled",
            "cut_down",
            "demolished",
            "destroyed",
            "disused",
            "abandoned",
        ]
    ):
        return "lifecycle"
    if any(
        t.get(k, "").lower()
        in {"dead", "stump", "removed", "felled", "cut_down", "demolished", "destroyed"}
        for k in [
            "tree",
            "status",
            "condition",
            "health",
            "tree:condition",
            "tree:status",
            "life_stage",
        ]
    ):
        return "lifecycle"
    if any(
        k in t
        for k in ["removed:natural", "demolished:natural", "destroyed:natural", "razed:natural"]
    ):
        return "lifecycle"
    if any(t.get(k, "").lower() in {"private", "no", "restricted"} for k in ["access"]):
        return "access"
    return None


def reduce_response(data, target, center, r, wider, fetched):
    obj = json.loads(data)
    if obj.get("remark") or obj.get("version") != 0.6:
        raise ValueError("Overpass remark or unexpected API version")
    stamp = obj["osm3s"]["timestamp_osm_base"]
    datetime.fromisoformat(stamp)
    elements = obj["elements"]
    counts, nodes = [], []
    for el in elements:
        if el["type"] == "count" and not nodes and el["tags"]["total"] == el["tags"]["nodes"]:
            n = int(el["tags"]["nodes"])
            if n < 0:
                raise ValueError("Negative tree count")
            counts.append(n)
        elif el["type"] == "node":
            nodes.append(el)
        else:
            raise ValueError("Unexpected element type or count order")
    if not counts or len(nodes) != counts[-1] or len(nodes) > MAX_NODES:
        raise ValueError("Partial response or unresolved dense window")
    radii = [r]
    if counts[0] < 25 and wider:
        radii.append(5000)
    for count in counts[1:] if len(radii) > 1 else counts:
        if count > MAX_NODES:
            r //= 2
            radii.append(r)
    if len(radii) != len(counts):
        raise ValueError("Unexpected radius branch")
    for i in range(1, len(counts)):
        if (counts[i] > counts[i - 1] and radii[i] < radii[i - 1]) or (
            counts[i] < counts[i - 1] and radii[i] > radii[i - 1]
        ):
            raise ValueError("Non-monotonic circle counts")
    selected, excluded = [], defaultdict(list)
    ids, coords = set(), set()
    for node in sorted(nodes, key=lambda a: a["id"]):
        node_id, v, t = node["id"], node["version"], node["tags"]
        x, y = node["lon"], node["lat"]
        if not (
            type(node_id) == int
            and node_id > 0
            and type(v) == int
            and v > 0
            and t["natural"] == "tree"
            and node_id not in ids
            and -180 <= x <= 180
            and -90 <= y <= 90
            and distance(*center, x, y) <= radii[-1] * 1.001 + 1
        ):
            raise ValueError("Invalid node or outside search radius")
        ids.add(node_id)
        reason = reject(t)
        if reason or (x, y) in coords:
            excluded[reason or "duplicatePosition"].append(str(node_id))
            continue
        coords.add((x, y))
        tags = {k: label(t[k]) for k in sorted(t) if LOCAL.fullmatch(k) and label(t[k])}
        selected.append(
            [
                str(node_id),
                v,
                x,
                y,
                label(t.get("species")),
                label(t.get("genus")),
                label(t.get("name")),
                label(t.get("ref"), True),
                tags,
            ]
        )
    return {
        "targetId": target,
        "center": center,
        "radius": radii[-1],
        "retrievedAt": fetched,
        "timestamp": stamp,
        "source": url(center[1], center[0], radii[0], wider),
        "sourceSha256": digest(data),
        "attribution": CREDIT,
        "license": LICENSE,
        "allTreeNodes": counts[-1],
        "excluded": excluded,
        "queries": [list(pair) for pair in zip(radii, counts)],
        "columns": COLS,
        "rows": selected,
    }


def fetch(source):
    req = request.Request(source, headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
    with request.urlopen(req, timeout=60) as resp:
        if resp.status != 200 or resp.geturl() != source:
            raise ValueError("Unexpected status or redirect")
        data = resp.read(MAX_RESPONSE + 1)
        if data.startswith(b"\x1f\x8b"):
            data = gzip.GzipFile(fileobj=BytesIO(data)).read(MAX_RESPONSE + 1)
        if len(data) > MAX_RESPONSE:
            raise ValueError("Response too large")
        return data


def save(folder, sample):
    raw = compact(sample)
    gz = gzip.compress(raw, compresslevel=7, mtime=0)
    dest = folder / (sample["targetId"] + ".json.gz")
    temp = dest.with_suffix(".tmp")
    temp.write_bytes(gz)
    temp.replace(dest)
    return {
        "sha256": digest(raw),
        "gzipSha256": digest(gz),
        "size": len(gz),
        "count": len(sample["rows"]),
        "radius": sample["radius"],
        "queries": sample["queries"],
        "sourceSha256": sample["sourceSha256"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--roster", type=Path, default=ROOT.parent / "scope" / "targets.json")
    parser.add_argument("--dir", type=Path, default=ROOT)
    targets = parser.add_mutually_exclusive_group(required=True)
    targets.add_argument("--ids", nargs="+")
    targets.add_argument(
        "--missing", action="store_true", help="Study unserved places with reviewed coordinates."
    )
    parser.add_argument(
        "--secondary",
        type=int,
        choices=(2000, 5000, 8000),
        help="Secondary circle with no widening, for individually selected targets only.",
    )
    parser.add_argument("--disk-mb", type=int, default=60)
    parser.add_argument("--limit", type=int, default=1000)
    opts = parser.parse_args()
    if opts.secondary and not opts.ids:
        parser.error("--secondary requires explicit target IDs")
    folder = opts.dir / "samples"
    folder.mkdir(exist_ok=True, parents=True)
    logfile = opts.dir / "events.jsonl"
    previous = (
        [json.loads(line) for line in logfile.read_text().splitlines()] if logfile.exists() else []
    )
    calls = len(previous)
    used = sum(e["bytes"] for e in previous)
    last = max((e["started"] for e in previous), default=0)
    points = sum(e.get("count", 0) for e in previous)
    failed = 0
    roster = sorted(
        load(opts.roster),
        key=lambda r: (
            not r["capital"],
            not r["capital"] and r["iso2"] == "IN",
            not r["id"].startswith("wup"),
            r["id"],
        ),
    )
    plan = make(roster)
    if opts.missing:
        if any(r["status"] == "unreviewed" for r in roster):
            raise ValueError("Check roster coordinates and source matches before fetching.")
        roster = [r for r in roster if not r["dataset_ids"] or "losangeles" in r["dataset_ids"]]
    elif opts.ids:
        roster = [r for r in roster if r["id"] in opts.ids]
    else:
        raise ValueError("Supply --ids or --missing")
    if opts.ids and {r["id"] for r in roster} != set(opts.ids):
        raise ValueError("Unknown target ID")
    for row in roster[: opts.limit]:
        key = row["id"]
        if not re.fullmatch("[a-z0-9-]+", key):
            raise ValueError("Unexpected target ID")
        if (folder / (key + ".json.gz")).exists():
            continue
        if calls >= 1100 or used > 838_000_000 or points + MAX_NODES > 1_600_000 or failed >= 3:
            print("Stopped at budget or repeated errors", flush=True)
            return
        if (
            sum(f.stat().st_size for f in folder.iterdir()) > opts.disk_mb * 1_000_000 - 2_000_000
            or shutil.disk_usage(folder).free < 80_000_000
        ):
            print("Stopped for disk budget", flush=True)
            return
        center = [row["longitude"], row["latitude"]]
        if not (-180 <= center[0] <= 180 and -90 <= center[1] <= 90):
            raise ValueError("Invalid city coordinates")
        r, wider = plan[key]["radius"], plan[key]["wider"]
        if opts.secondary:
            r, wider = opts.secondary, False
        source = url(center[1], center[0], r, wider)
        time.sleep(max(0, last + MIN_INTERVAL - time.time()))
        if (opts.dir / "STOP").exists():
            return
        last = time.time()
        evt = {"id": key, "started": last, "center": center, "bytes": MAX_RESPONSE}
        try:
            data = fetch(source)
            evt["bytes"] = len(data)
            sample = reduce_response(data, key, center, r, wider, now())
            evt.update(save(folder, sample))
            points += evt["count"]
            failed = 0
        except error.HTTPError as ex:
            evt["error"] = f"HTTP {ex.code}"
            failed += 1
            if ex.code in (400, 401, 403, 429):
                failed = 3
        except (OSError, ValueError, TypeError, KeyError, error.URLError) as ex:
            evt["error"] = type(ex).__name__ + ": " + str(ex)[:100]
            failed += 1
        evt["end"] = now()
        calls += 1
        used += evt["bytes"]
        with logfile.open("ab") as stream:
            stream.write(compact(evt))
        print(
            evt["end"],
            key,
            row["name"],
            evt.get("queries"),
            evt.get("count"),
            evt.get("error", ""),
            flush=True,
        )
        if failed >= 3:
            print("Acquisition paused after a blocking or repeated error.", flush=True)
            return
        if failed:
            time.sleep(60)


if __name__ == "__main__":
    main()
