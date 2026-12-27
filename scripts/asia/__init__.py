"""Checked input and GeoJSON staging for the Asian inventories."""

import hashlib
import json
import re
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from tempfile import NamedTemporaryFile

from shapely import contains_xy, intersects_xy, prepare, union_all
from shapely.geometry import shape

CC_BY = "https://creativecommons.org/licenses/by/4.0/"
UNKNOWN = {"kind": "unknown"}
INSET = 0.00025  # degrees, not a constant metre distance


def fetch(requests, url, expected=None, *, form=None):
    req = urllib.request.Request(url, headers={"User-Agent": "TreeAtlas/1.0 (+https://github.com/dvkam/tree-atlas)"})
    with urllib.request.urlopen(req, data=form.encode() if form else None, timeout=180) as response:
        if response.status != 200:
            raise ValueError(f"Incomplete response from {url}")
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if expected and digest != expected:
        raise ValueError(f"Unreviewed source at {url}. Repeat the licence, completeness and geographic checks.")
    requests.append({
        "url": url, **({"method": "POST", "form": form} if form else {}),
        "sha256": digest, "bytes": len(data),
        "retrievedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    })
    return data


class PageText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = False

    def handle_starttag(self, tag, attrs):
        self.skip = tag in ("script", "style")

    def handle_endtag(self, tag):
        self.skip = False

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def check_page(data, *required):
    page = PageText()
    page.feed(data.decode("utf-8"))
    text = re.sub(r"\s+", "", "".join(page.parts))
    for label in required:
        if re.sub(r"\s+", "", label) not in text:
            raise ValueError(f"Review source and licence before updating. Missing {label!r}")
    return text


def boundary(features, count):
    geometries = [shape(f["geometry"]) for f in features]
    if len(geometries) != count or any(
        not g.is_valid or g.is_empty or g.geom_type not in ("Polygon", "MultiPolygon") for g in geometries
    ):
        raise ValueError("Incomplete or invalid administrative boundary")
    merged = union_all(geometries)
    if not merged.is_valid:
        raise ValueError("Invalid union of administrative areas")
    prepare(merged)
    return merged


def select(geometry, xy):
    """Exclude the exact edge and a narrow inner strip. Preserve polygon holes."""
    x, y = zip(*xy)
    inside = contains_xy(geometry, x, y)
    edge = intersects_xy(geometry.boundary, x, y)
    inset = geometry.buffer(-INSET)
    if not inset.is_valid or inset.is_empty:
        raise ValueError("Invalid inner boundary")
    retained = contains_xy(inset, x, y) & inside
    return retained, {
        "insetDegrees": INSET, "onBoundary": int(edge.sum()), "strictlyInside": int(inside.sum()),
        "excludedInnerStrip": int(inside.sum() - retained.sum()),
    }


def tree(source_id, x, y, common=None, scientific=None, *, notes=None, **fields):
    if (x is None) != (y is None):
        raise ValueError("Incomplete point")
    return {
        "type": "Feature",
        "geometry": None if x is None else {"type": "Point", "coordinates": [x, y]},
        "properties": {"atlas": {
            "sourceId": source_id, "idScope": "release", "tag": None,
            "scientificName": scientific, "commonName": common, "location": None,
            "height": UNKNOWN, "crown": UNKNOWN, "circumference": UNKNOWN,
            "plantingYear": None, "plantingEstimated": False, "age": None,
            "observedAt": None, "status": "unknown",
            **({"qualityNotes": notes} if notes else {}), **fields,
        }},
    }


def note_shared(features):
    coords = Counter(tuple(f["geometry"]["coordinates"]) for f in features if f["geometry"])
    for f in features:
        if f["geometry"] and coords[tuple(f["geometry"]["coordinates"])] > 1:
            f["properties"]["atlas"].setdefault("qualityNotes", []).append(
                "Other records share this reported position. Distinct records may describe the same tree."
            )


def stage(root, city, features, count, bounds, requests, **metadata):
    """Write large inventories incrementally and publish only a complete, verified file."""
    west, south, east, north = bounds
    ids, points = set(), set()
    digest = hashlib.sha256()
    stream = NamedTemporaryFile(dir=root, delete=False)
    path = Path(stream.name)

    def write(chunk):
        digest.update(chunk)
        stream.write(chunk)

    try:
        with stream:
            write(b'{"type":"FeatureCollection","features":[')
            for i, feature in enumerate(features):
                key = feature["properties"]["atlas"]["sourceId"]
                if not key or key in ids:
                    raise ValueError(f"{city}: blank or repeated source identity {key!r}")
                ids.add(key)
                if feature["geometry"]:
                    x, y = feature["geometry"]["coordinates"]
                    if not (west <= x <= east and south <= y <= north):
                        raise ValueError(f"{city}: unexpected position for {key}")
                    points.add((x, y))
                if i:
                    write(b",")
                write(json.dumps(feature, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode())
            write(b"]}")
        if len(ids) != count or not points:
            raise ValueError(f"{city}: unexpected number of records or no mapped trees")
        xs, ys = zip(*points)
        sha = digest.hexdigest()
        filename = f"{city}-{sha[:16]}.json"
        path.replace(root / filename)
    finally:
        path.unlink(missing_ok=True)
    print(f"{city}: {count:,} records, {len(points):,} distinct positions", flush=True)
    return {
        "id": city, "file": filename, "sha256": sha, "count": count,
        "bbox": [min(xs), min(ys), max(xs), max(ys)], "distinctPositions": len(points),
        "retrievedAt": requests[-1]["retrievedAt"], "requests": requests, **metadata,
    }
