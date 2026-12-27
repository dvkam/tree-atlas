"""Reproduce the atlas input files from the separate ODbL database, offline."""

import argparse
import gzip
import json
import math
import re
from hashlib import sha256
from pathlib import Path

DATABASE = Path(__file__).resolve().parents[2] / "data/community-maps/world"
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"
COLUMNS = ["node", "version", "lon", "lat", "species", "genus", "name", "ref", "local"]
UNKNOWN = {"kind": "unknown"}


def emit(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def digest(raw):
    return sha256(raw).hexdigest()


def field(row):
    """Use one unambiguous original label. Never translate or infer a species."""
    node, version, lon, lat, species, genus, name, ref, local = row
    if not re.fullmatch(r"[1-9][0-9]*", node) or not isinstance(version, int) or version < 1:
        raise ValueError("Invalid node")
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ValueError("Invalid position")
    notes = []
    scientific = None
    if species:
        if re.fullmatch(r"[A-Z][a-z]+ (?:× ?|x )?[a-z][a-z-]*(?: [^;+|/]+)?", species):
            scientific = species
        else:
            notes.append(f"Unresolved species label on the map: {species}")
    if not scientific and genus:
        if re.fullmatch("[A-Z][a-z]+", genus):
            scientific = genus
            notes.append("Genus only. Species unknown.")
        else:
            notes.append(f"Unresolved genus label on the map: {genus}")
    common = local.get("common_name")
    if common is None:
        for key in sorted(local):
            if key.startswith(("common_name:", "species:")) and not any(
                separator in local[key] for separator in [";", "+", "|", "/"]
            ):
                common = local[key]
                notes.append(f"Local map label from {key}. No translation or taxonomic check.")
                break
    if name:
        notes.append(f"Name on the map: {name}")
    atlas = dict(
        sourceId=node,
        idScope="release",
        tag=ref,
        scientificName=scientific,
        commonName=common,
        location=None,
        height=UNKNOWN,
        crown=UNKNOWN,
        circumference=UNKNOWN,
        plantingYear=None,
        plantingEstimated=False,
        age=None,
        observedAt=None,
        status="unknown",
    )
    if notes:
        atlas["qualityNotes"] = notes
    return dict(type="Feature", geometry=dict(type="Point", coordinates=[lon,lat]),
                properties=dict(atlas=atlas))


def extent(sample):
    """The search window remains legible even for one point or a single line."""
    x,y = sample["center"]
    if not (-180 < x < 180 and -90 < y < 90 and 0 < sample["radius"] <= 5000):
        raise ValueError("Invalid study extent")
    dy = (sample["radius"] + 12) / 110500
    dx = dy / math.cos(math.radians(abs(y)+dy))
    return [round(x-dx,8), round(y-dy,8), round(x+dx,8), round(y+dy,8)]


def adapt(info, raw, ids):
    key = info["id"]
    if digest(raw) != info["sha256"]:
        raise ValueError(f"{key} subset checksum mismatch")
    d = json.loads(gzip.decompress(raw))
    if (d["targetId"] != info["targetId"] or d["columns"] != COLUMNS
            or d["center"] != info["center"] or d["license"] != LICENSE):
        raise ValueError(f"{key} metadata mismatch")
    n = len(d["rows"])
    if n < 1 or n+sum(map(len,d["excluded"].values())) != d["allTreeNodes"]:
        raise ValueError(f"{key} incomplete node accounting")
    rejected = [item for group in d["excluded"].values() for item in group]
    if (len(rejected) != len(set(rejected)) or set(d.get("review",{})) != set(d["excluded"].get("individualReview",[]))
            or any(not re.fullmatch(r"[1-9][0-9]*",item) for item in rejected)):
        raise ValueError(f"{key} invalid exclusions")
    if set(rejected).intersection(ids):
        raise ValueError(f"{key} repeated exclusions")
    ids.update(rejected)
    points = set()
    features = []
    bbox = extent(d)
    x,y = d["center"]
    for row in d["rows"]:
        record = field(row)
        node,_,lon,lat = row[:4]
        if node in ids or (lon,lat) in points or (lon,lat) == (0,0):
            raise ValueError(f"{key} duplicate node or position {node}")
        if not (bbox[0]<=lon<=bbox[2] and bbox[1]<=lat<=bbox[3]):
            raise ValueError(f"{key} {node} outside extent")
        a = math.sin(math.radians(lat-y)/2)**2
        a += math.cos(math.radians(y))*math.cos(math.radians(lat))*math.sin(math.radians(lon-x)/2)**2
        if 12742000 * math.asin(math.sqrt(a)) > d["radius"]+12:
            raise ValueError(f"{key} {node} outside study radius")
        features.append(record)
        ids.add(node)
        points.add((lon,lat))
    payload=emit(dict(type="FeatureCollection",features=features))
    sha=digest(payload)
    radius=d["radius"]
    source=dict(
        id=key,city=info["city"],country=info["country"],targetId=d["targetId"],
        file=f"{key}-{sha[:16]}.json",sha256=sha,count=n,bbox=bbox,scope="study",
        retrievedAt=d["retrievedAt"],url=f"https://www.openstreetmap.org/#map=14/{y}/{x}",
        licence="ODbL 1.0",licenceUrl=LICENSE,attribution="© OpenStreetMap contributors. Adapted by Tree Atlas.",
        coverage=(f"Community map sample of individual tree nodes within {radius:,} m of "
                  f"{y}°, {x}°. The circle can cross local boundaries. It does not measure citywide "
                  "coverage or confirm that trees remain in place. Names are contributor labels."),
        database=dict(path=f"data/community-maps/world/{key}.json.gz",sha256=info["sha256"]),
        communitySha256=digest(gzip.decompress(raw)),
        center=d["center"],radiusMeters=radius,osmBase=d["timestamp"],queries=d["queries"],
        inputNodes=d["allTreeNodes"],excluded={k:len(v) for k,v in d["excluded"].items()},
        requests=[dict(url=d["source"],sha256=d["sourceSha256"],retrievedAt=d["retrievedAt"])],
    )
    return source,payload


def convert(root, output, only=None):
    records=json.loads((root/"index.json").read_bytes())
    keys=set()
    ids=set()
    sources=[]
    output.mkdir(exist_ok=True,parents=True)
    for info in records:
        key=info["id"]
        if not re.fullmatch("[a-z]+osm",key) or key in keys:
            raise ValueError("Invalid inventory key")
        keys.add(key)
        if only is not None and key not in only:
            continue
        raw=(root/f"{key}.json.gz").read_bytes()
        source,payload=adapt(info,raw,ids)
        (output/f"{key}-community.json").write_bytes(gzip.decompress(raw))
        (output/source["file"]).write_bytes(payload)
        sources.append(source)
    if only and only-keys:
        raise ValueError(f"Unknown studies: {only-keys}")
    (output/"urban-provenance.json").write_bytes(emit(dict(sources=sources)))
    return sources


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("output",type=Path)
    cli.add_argument("--only",nargs="+")
    args=cli.parse_args()
    sources=convert(DATABASE,args.output,set(args.only) if args.only else None)
    print(len(sources),"studies",sum(s["count"] for s in sources),"records")
