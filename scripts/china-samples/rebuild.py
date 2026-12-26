"""Reproduce the two pinned ODbL extracts from Geofabrik files in argv[1].

Requires Python 3.12, osmium 4.4.0 and shapely 2.2.0. Normal builds and
data refreshes use the small, reviewed extracts and do not need these packages.
"""
from pathlib import Path
import hashlib
import json
import sys

import osmium
from shapely import contains_xy, from_wkb


SOURCES = {
    # OSM admin_level 6 districts. The municipal relation was incomplete in this extract.
    "beijing": ("beijing", "1a7e83cd2f9fe73966d23cf82d71756750e705dc11839694f61e91a8205bd682",
                {288600: "东城区", 2988946: "丰台区", 5505984: "海淀区", 2988933: "朝阳区"}),
    # OSM admin_level 5 municipality.
    "guangzhou": ("guangdong", "e67df6d011e8d84452c01c6a4b348eabdd34c487cf9a06591e9acddc884a2ff0",
                  {3287346: "广州市"}),
}


def rebuild(city, root):
    area, digest, relations = SOURCES[city]
    file = root / (area + "-261225.osm.pbf")
    with file.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"{city}: unreviewed extract")
    factory = osmium.geom.WKBFactory()
    polygons = {}
    regions = osmium.FileProcessor(str(file)).with_areas(
        osmium.filter.IdFilter(list(relations))
    ).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
    for region in regions:
        if region.from_way() or region.orig_id() not in relations:
            continue
        label = relations[region.orig_id()]
        polygon = from_wkb(bytes.fromhex(factory.create_multipolygon(region)))
        if not polygon.is_valid or region.tags.get("name") != label:
            raise ValueError("Invalid administrative relation")
        polygons[label] = polygon
    if len(polygons) != len(relations):
        raise ValueError("Incomplete boundary set")
    nodes = osmium.FileProcessor(str(file), osmium.osm.NODE).with_filter(
        osmium.filter.TagFilter(("natural", "tree"))
    )
    selected = []
    total = 0
    excluded = []
    for node in nodes:
        x, y = node.location.lon, node.location.lat
        within = [label for label, polygon in polygons.items() if contains_xy(polygon, x, y)]
        if not within:
            continue
        if len(within) > 1:
            raise ValueError("Overlapping boundary assignment")
        total += 1
        species = node.tags.get("species")
        if not species:
            continue
        if "+" in species or ";" in species:
            excluded.append(node.id)
            continue
        selected.append([str(node.id), node.version, x, y, within[0], species,
                         node.tags.get("name"), node.tags.get("ref")])
    sample = {
        "attribution": "© OpenStreetMap contributors. Selected and adapted by Tree Atlas. ODbL 1.0.",
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "source": f"https://download.geofabrik.de/asia/china/{area}/{file.name}",
        "sourceSha256": digest,
        "relations": relations,
        "allTreeNodes": total,
        "multipleSpecies": excluded,
        "columns": ["node", "version", "lon", "lat", "region", "species", "name", "ref"],
        "rows": sorted(selected),
    }
    out = Path("data/community-maps") / (city + ".json")
    out.parent.mkdir(parents=True, exist_ok=True)
    data = (json.dumps(sample, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    if out.exists() and out.read_bytes() != data:
        raise ValueError("Regenerated data does not match the reviewed sample")
    if not out.exists():
        out.write_bytes(data)
    print(city, total, len(selected), excluded, hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    for key in SOURCES:
        rebuild(key, Path(sys.argv[1]))
