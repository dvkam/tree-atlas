"""Acquire the pinned Figshare study using only the Python 3 standard library."""

import hashlib
import io
import json
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

DOI = "10.6084/m9.figshare.28650620.v2"
TITLE = "Large old trees are refuges for avian frugivores under strong urbanisation pressures"
WORKBOOK = "94bd232d7784aa1f4103a81d30e11903aa90f416e88009091581e587506e876e"
METHOD = "9d296c408c165b8454290ff1dce200665f07fbde808f5973448027d26d27ede5"
CC = "https://creativecommons.org/licenses/by/4.0/"
HEADER = "ID_tree Tree_Chinese Tree Longitude Latitude Height DBH Canopy_EW Canopy_NS Age District Location".split()

# Landmark comparisons apply only to these exact bytes. See docs/source-apis/wuhan.md.
CONFLICTS = {"42011100001", "42011100019"}
CHECKED = {
    "42010600094", "42010600097", "42010600068", "42010600066", "42010600044",
    "42010600051", "42010600021", "42010600169", "42010600167", "42010500013",
    "42010600085", "42010600082", "42011100006",
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_trees(book):
    # This is a fixed, hash-pinned OOXML document, not a general spreadsheet reader.
    if digest(book) != WORKBOOK:
        raise ValueError("Unreviewed Wuhan workbook")
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with zipfile.ZipFile(io.BytesIO(book)) as archive:
        strings = ET.fromstring(archive.read("xl/sharedStrings.xml"))
        shared = ["".join(entry.itertext()) for entry in strings.findall(ns + "si")]
        xml = ET.fromstring(archive.read("xl/worksheets/sheet3.xml"))
    rows = []
    for row in xml.iter(ns + "row"):
        cells = [c for c in row.findall(ns + "c") if c.find(ns + "v") is not None]
        if not cells:  # formatting extends to row 1,048,100
            continue
        if [c.attrib["r"] for c in cells] != [col + row.attrib["r"] for col in "ABCDEFGHIJKL"]:
            raise ValueError("Unexpected Data_Tree columns")
        values = []
        for cell in cells:
            value = cell.findtext(ns + "v")
            values.append(shared[int(value)] if cell.get("t") == "s" else value)
        rows.append(values)
    if len(rows) != 31 or rows[0] != HEADER:
        raise ValueError("Incomplete Wuhan tree sheet")
    return rows[1:]


def adapt(row):
    ref, common, scientific, x, y, height, dbh, ew, ns, age, district, site = row
    if not re.fullmatch(r"4201\d{7}", ref) or not all((common, scientific, district, site)):
        raise ValueError("Invalid tree identity or description")
    lon, lat = float(x), float(y)
    if not (113.68 <= lon <= 115.09 and 29.96 <= lat <= 31.37):
        raise ValueError("Unexpected Wuhan position")
    for value in (height, dbh, ew, ns, age):
        if not (math.isfinite(float(value)) and float(value) > 0):
            raise ValueError("Unexpected tree measurement")
    position = {"type": "Point", "coordinates": [lon, lat]}
    notes = []
    if ref in CONFLICTS:
        position = None
        notes.append(f"Study point ({x}, {y}) conflicts with the named campus. Position withheld.")
    elif ref not in CHECKED:
        notes.append("Low position confidence. The published study point has no independent site check.")
    notes.append(f"Study crown widths: {ew} m east–west and {ns} m north–south. The displayed spread is their mean.")
    return {
        "type": "Feature", "geometry": position,
        "properties": {"atlas": {
            "sourceId": ref, "idScope": "release", "tag": None,
            "scientificName": scientific, "commonName": common,
            "location": f"{district} · {site}",
            "height": {"kind": "value", "value": float(height), "unit": "m"},
            "crown": {"kind": "value", "value": round((float(ew) + float(ns)) / 2, 4), "unit": "m"},
            "circumference": {"kind": "unknown"},
            "diameterAtBreastHeight": f"{dbh} cm at 1.3 m",
            "age": age, "plantingYear": None, "plantingEstimated": False,
            "observedAt": None, "status": "unknown", "qualityNotes": notes,
        }},
    }


def acquire(root):
    requests = []

    def get(url):
        with urllib.request.urlopen(url, timeout=90) as response:
            if response.status != 200:
                raise ValueError(f"Incomplete response from {url}")
            data = response.read()
        requests.append({
            "url": url, "sha256": digest(data), "bytes": len(data),
            "retrievedAt": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        })
        return data

    record = json.loads(get("https://api.datacite.org/dois/" + DOI))["data"]["attributes"]
    article = json.loads(get("https://api.figshare.com/v2/articles/28650620/versions/2"))
    if not (
        record["doi"] == article["doi"] == DOI and record["titles"][0]["title"] == TITLE
        and record["creators"][0]["name"] == "Xie, Lin"
        and [r.get("rightsUri") for r in record["rightsList"]] == [CC + "legalcode"]
        and article["license"]["url"] in (None, CC)
    ):
        raise ValueError("Review Wuhan attribution and rights")
    files = {f["name"]: f["download_url"] for f in article["files"]}
    if (files["code.Rmd"] != "https://ndownloader.figshare.com/files/53180048"
            or files["data.xlsx"] != "https://ndownloader.figshare.com/files/53179997"):
        raise ValueError("Review Wuhan distribution URLs")
    # Verify the reviewed CRS and aggregation method, never execute a remote script.
    if digest(get(files["code.Rmd"])) != METHOD:
        raise ValueError("Review changes to the Wuhan methods")
    rows = read_trees(get(files["data.xlsx"]))
    features = [adapt(row) for row in rows]
    ids = {row[0] for row in rows}
    if (len(ids) != 30 or not (CHECKED | CONFLICTS) <= ids
            or sorted(Counter(row[2] for row in rows).values()) != [10, 10, 10]):
        raise ValueError("Unexpected Wuhan study composition")
    points = [f["geometry"]["coordinates"] for f in features if f["geometry"]]
    xs, ys = zip(*points)
    payload = json.dumps({"type": "FeatureCollection", "features": features},
                         ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    sha = digest(payload)
    name = f"wuhan-{sha[:16]}.json"
    source = {
        "id": "wuhan", "scope": "study", "file": name, "sha256": sha,
        "count": len(rows), "bbox": [min(xs), min(ys), max(xs), max(ys)],
        "retrievedAt": requests[-1]["retrievedAt"], "url": "https://doi.org/" + DOI,
        "licence": "CC BY 4.0", "licenceUrl": CC,
        "attribution": f"Lin Xie (2025), {TITLE}. Figshare, version 2. Tree Atlas adapted the tree sheet, averaged crown widths and withheld two conflicting positions.",
        "coverage": "Research sample of 30 old trees across three species. No citywide coverage. Two conflicting positions are withheld. Fifteen other positions have no independent site check.",
        "coordinateReferenceSystem": "Author code.Rmd lines 129 and 445 specify longitude and latitude in EPSG:4326. No offset applied.",
        "transformations": "Data_Tree only. ID_tree within release. Mean of east–west and north–south widths. Height in m and breast-height diameter in cm. Bird survey dates excluded.",
        "requests": requests,
    }
    root.mkdir(exist_ok=True, parents=True)
    (root / name).write_bytes(payload)
    temp = root / "wuhan-provenance.tmp"
    temp.write_text(json.dumps({"sources": [source]}, indent=2, ensure_ascii=False), encoding="utf-8")
    temp.replace(root / "wuhan-provenance.json")
    print(f"Wuhan study: {len(rows)} records, {len(points)} positions")


if __name__ == "__main__":
    acquire(Path("data/raw"))
