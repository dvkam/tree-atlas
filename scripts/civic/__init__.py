"""Checked source downloads and staging of independent civic inventories."""

import gzip
import hashlib
import json
import re
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

CC_BY = dict(licence="CC BY 4.0", licenceUrl="https://creativecommons.org/licenses/by/4.0/")
UNKNOWN = {"kind": "unknown"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fetch(log, url, expected=None, *, size_limit=64 << 20):
    """Hash the exact uncompressed response body. Fail on truncation or changed pinned files."""
    request = urllib.request.Request(url, headers={
        "User-Agent": "TreeAtlas/1.0 (+https://github.com/dvkam/tree-atlas)",
        "Accept-Encoding": "identity",
    })
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=150) as response:
                body = response.read(size_limit + 1)
                require(response.status == 200 and 0 < len(body) <= size_limit, f"Incomplete or oversized response from {url}")
                require(int(response.headers.get("Content-Length", len(body))) == len(body), f"Truncated file at {url}")
                break
        except (urllib.error.URLError, TimeoutError) as error:
            if attempt == 2 or getattr(error, "code", 500) not in (429, 500, 502, 503, 504):
                raise
            time.sleep(3 * (attempt + 1))
    digest = hashlib.sha256(body).hexdigest()
    require(not expected or expected == digest, f"Source changed at {url}. Repeat rights and content review.")
    log.append({
        "url": url, "sha256": digest, "bytes": len(body),
        "retrievedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    })
    return body


def data(log, url):
    result = json.loads(fetch(log, url).decode("utf-8-sig"))
    require("error" not in result, f"API error from {url}")
    return result


def text(s):
    return str(s).strip() or None if s is not None else None


def tree(key, x, y, *, scientific=None, common=None, notes=None, **extra):
    require((x is None) == (y is None), f"Incomplete coordinates for {key}")
    return {
        "type": "Feature",
        "geometry": None if x is None else {"type": "Point", "coordinates": [x, y]},
        "properties": {"atlas": {
            "sourceId": key, "idScope": "release", "tag": None,
            "scientificName": text(scientific), "commonName": text(common), "location": None,
            "height": UNKNOWN, "crown": UNKNOWN, "circumference": UNKNOWN,
            "plantingYear": None, "plantingEstimated": False, "age": None,
            "observedAt": None, "status": "unknown",
            **({"qualityNotes": notes} if notes else {}), **extra,
        }},
    }


def annotate_shared(features):
    coords = Counter(tuple(f["geometry"]["coordinates"]) for f in features if f["geometry"])
    for f in features:
        if f["geometry"] and coords[tuple(f["geometry"]["coordinates"])] > 1:
            f["properties"]["atlas"].setdefault("qualityNotes", []).append(
                "Several entries share this source position. Their identities are separate in this release."
            )


def stage(root, key, features, count, bounds, log, *, compressed=False, **metadata):
    """Stream records to a temporary file until all checks pass. The hash always covers plain JSON."""
    require(re.fullmatch("[a-z]+", key), "Unexpected inventory key")
    root.mkdir(exist_ok=True, parents=True)
    west, south, east, north = bounds
    ids, points = set(), set()
    digest = hashlib.sha256()
    temp = NamedTemporaryFile(dir=root, delete=False)
    path = Path(temp.name)
    located = named = total_bytes = 0

    def write(chunk):
        nonlocal total_bytes
        total_bytes += len(chunk)
        digest.update(chunk)
        stream.write(chunk)

    try:
        with temp:
            stream = gzip.GzipFile(filename="", mode="wb", fileobj=temp, compresslevel=5, mtime=0) if compressed else temp
            with stream:
                write(b'{"type":"FeatureCollection","features":[')
                for i, feature in enumerate(features):
                    attrs = feature["properties"]["atlas"]
                    identity = attrs["sourceId"]
                    require(text(identity) and identity not in ids, f"{key} missing or repeated ID {identity!r}")
                    ids.add(identity)
                    if attrs["scientificName"] or attrs["commonName"]:
                        named += 1
                    if feature["geometry"]:
                        x, y = feature["geometry"]["coordinates"]
                        require(west <= x <= east and south <= y <= north, f"{key} outlier {identity} {(x,y)}")
                        points.add((x, y))
                        located += 1
                    if i:
                        write(b",")
                    write(json.dumps(feature, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode())
                write(b"]}")
        require(len(ids) == count and points, f"{key} requires {count} records, received {len(ids)}")
        xmin, xmax = min(x for x, _ in points), max(x for x, _ in points)
        ymin, ymax = min(y for _, y in points), max(y for _, y in points)
        require(xmin < xmax and ymin < ymax, f"{key} extent collapsed")
        sha = digest.hexdigest()
        filename = f"{key}-{sha[:16]}.json"
        source = {
            "id": key, "file": filename, "sha256": sha, "count": count, "locatedCount": located,
            "namedCount": named, "distinctPositions": len(points), "bbox": [xmin, ymin, xmax, ymax],
            "retrievedAt": log[-1]["retrievedAt"], "requests": log, **metadata,
        }
        path.replace(root / (filename + (".gz" if compressed else "")))
        with NamedTemporaryFile(dir=root, delete=False) as record:
            record.write(json.dumps({"sources": [source]}, ensure_ascii=False, indent=2).encode())
        Path(record.name).replace(root / f"{key}-provenance.json")
    finally:
        path.unlink(missing_ok=True)
    print(f"{key} {count:,} records, {located:,} mapped, {named:,} named, {len(points):,} positions, {total_bytes:,} bytes.", flush=True)
    return source
