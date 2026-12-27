"""Consolidated Montréal public-tree inventory. The separate borough and history files overlap it."""

import csv
import io
import json
from collections import Counter, defaultdict
from datetime import date

from . import CC_BY, data, fetch, require, stage, tree

HOST = "https://donnees.montreal.ca"
CATALOG = HOST + "/api/3/action/package_show?id="
ASSETS = HOST + "/dataset/"
TREES = "64e28fe6-ef37-437a-972d-d1d3f1f7d891"
TREE_URL = ASSETS + "b89fd27d-4b49-461b-8e54-fa2b34a628c4/resource/" + TREES + "/download/arbres-publics.csv"
ADMIN = "limites-administratives-agglomeration"
LAND = "limites-terrestres"
MAPS = {
    ADMIN: ("e18bfd07-edc8-4ce8-8a5a-3b617662a794", "c2357160a8dce9039283cae02408cf48f02c20fd183fb75b93f80234555f70ef", 34),
    LAND: ("92cb062a-11be-4222-9ea5-867e7e64c5ff", "225160c7d902d5cc8de7a02d84fd83465a4b930a8a891c65e2af61e4f5231a25", 72),
}


def resource(log, name, key):
    listing = data(log, CATALOG + name)["result"]
    require(listing["name"] == name and listing["license_id"] == "cc-by"
            and listing["license_url"].replace("http:", "https:") == CC_BY["licenceUrl"]
            and listing["organization"]["title"] == "Ville de Montréal", "Review Montréal attribution and licence")
    item, = (r for r in listing["resources"] if r["id"] == key)
    require(item["url"].startswith(ASSETS + listing["id"] + "/resource/" + key + "/download/"),
            "Review Montréal distribution URL")
    return item


def snapshot(log):
    item = resource(log, "arbres", TREES)
    require(item["url"] == TREE_URL and item["format"] == "CSV" and "Fichier consolidé" in item["name"],
            "Expected the consolidated municipal CSV")
    result = data(log, HOST + "/api/3/action/datastore_search?limit=0&resource_id=" + TREES)["result"]
    require(result["total"] > 300000 and item["size"] > 0, "Review Montréal coverage")
    return result["total"], item["size"], item["last_modified"], item["hash"]


def polygons(log, name):
    from shapely.geometry import shape

    key, digest, count = MAPS[name]
    item = resource(log, name, key)
    collection = json.loads(fetch(log, item["url"], digest))
    require(collection["crs"]["properties"]["name"] == "urn:ogc:def:crs:OGC:1.3:CRS84"
            and len(collection["features"]) == count, "Review Montréal boundary version")
    for feature in collection["features"]:
        geometry = shape(feature["geometry"])
        require(geometry.is_valid and geometry.geom_type in ("Polygon", "MultiPolygon"), "Invalid Montréal boundary")
        yield feature["properties"], geometry


def rows(raw):
    with io.TextIOWrapper(io.BytesIO(raw), encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream, strict=True):
            require(None not in row and None not in row.values(), "Incomplete Montréal row")
            require(bool(row["Longitude"]) == bool(row["Latitude"]), "Incomplete Montréal position")
            point = (float(row["Longitude"]), float(row["Latitude"])) if row["Longitude"] else None
            yield row, point


def checked_positions(log, raw):
    import shapely

    boroughs = {p["NOM"]: area for p, area in polygons(log, ADMIN) if p["TYPE"] == "Arrondissement"}
    land = shapely.union_all([g for _, g in polygons(log, LAND)])
    require(len(boroughs) == 19 and land.is_valid, "Review Montréal boroughs or land mask")
    shapely.prepare(land)
    groups, repeats = defaultdict(list), Counter()
    for row, point in rows(raw):
        if point:
            groups[row["ARROND_NOM"].replace(" - ", "-")].append(point)
            repeats[point] += 1
    require(len(groups) == 13 and groups.keys() <= boroughs.keys(), "Review Montréal borough coverage")
    approved = {}
    for name, points in groups.items():
        area = boroughs[name]
        shapely.prepare(area)
        x, y = zip(*points)
        in_area = shapely.contains_xy(area, x, y)
        on_land = shapely.contains_xy(land, x, y)
        approved[name] = {point: "borough" if not a else "land" if not b else "shared" if repeats[point] > 1 else None
                          for point, a, b in zip(points, in_area, on_land, strict=True)}
    return approved


REASONS = {
    "missing": "The city supplied no coordinates.",
    "borough": "This position falls outside the reported borough. Marker withheld.",
    "land": "This position falls outside the city’s archived land boundary. Marker withheld.",
    "shared": "Multiple entries share the same position, sometimes a whole park. Marker withheld.",
}


def planting(row, as_of):
    raw = row["Date_Plantation"]
    if not raw:
        return None
    day = date.fromisoformat(raw[:10])
    reported = row["Date_Releve"]
    if 1901 <= day.year and day <= as_of and (not reported or day <= date.fromisoformat(reported[:10]) <= as_of):
        return day.year
    return None


def records(raw, approved, as_of, withheld, categories, warnings):
    for row, point in rows(raw):
        kind, number = row["INV_TYPE"], row["EMP_NO"]
        require(kind in ("H", "R") and number.isdigit(), "Review Montréal inventory type and placement number")
        categories[kind] += 1
        key = kind + "-" + number
        name = row["ARROND_NOM"]
        notes = []
        reason = "missing" if point is None else approved[name.replace(" - ", "-")][point]
        if reason:
            withheld[reason] += 1
            notes.append(REASONS[reason])
            point = (None, None)
        scientific = row["Essence_latin"].strip()
        names = [row[field].strip() for field in ("Essence_fr", "Essence_ang")]
        common = " / ".join(dict.fromkeys(filter(None, names)))
        if scientific == "Divers":
            require(names == ["Divers", "Others"], "Review Montréal placeholder")
            warnings["unclassified"] += 1
            scientific = common = None
            notes.append("The source classifies this entry as Divers / Others.")
        year = planting(row, as_of)
        if row["Date_Plantation"] and year is None:
            notes.append("Planting or survey date outside the accepted range or sequence. Year omitted.")
            warnings["dates"] += 1
        yield tree(key, *point, tag=key, scientific=scientific, common=common, location=name,
                   plantingYear=year, notes=notes)


def acquire(root, compressed=False):
    log = []
    before = snapshot(log)
    raw = fetch(log, TREE_URL, size_limit=192 << 20)
    count, size, modified, _ = before
    require(len(raw) == size and before == snapshot(log), "Montréal CSV changed during retrieval")
    approved = checked_positions(log, raw)
    withheld, categories, warnings = Counter(), Counter(), Counter()
    return stage(
        root, "montreal", records(raw, approved, date.fromisoformat(modified[:10]), withheld, categories, warnings),
        count, (-74, 45.4, -73.45, 45.71), log, compressed=compressed,
        targetId="wup2025-ca-3645", city="Montréal", country="Canada", aliases=["Montreal"],
        scope="full", url=ASSETS + "arbres", **CC_BY,
        attribution=("Ville de Montréal, Arbres publics sur le territoire de la Ville, Limites administratives de "
                     "l’agglomération de Montréal and Limites terrestres de l’île de Montréal. Adapted by Tree Atlas."),
        coverage=("Consolidated public-tree inventory from 13 boroughs. Some boroughs omit park trees. Positions "
                  "can be imprecise or outdated. Entries with shared, missing or conflicting coordinates remain "
                  "searchable without markers."),
        identity="INV_TYPE and EMP_NO joined by a hyphen, unique in this release. EMP_NO alone can recur.",
        upstreamCount=count, sourceUpdatedAt=modified[:10], assetCategories=categories, withheld=withheld, warnings=warnings,
        coordinateReferenceSystem="CSV Longitude and Latitude checked against the city’s CRS84 GeoJSON polygons.",
        boundaries=[ASSETS + ADMIN, ASSETS + LAND],
        transformations=("Read the consolidated inventory only. Exclude all separate borough and diameter history "
                         "files. Check each point against the named borough and archived land outline. Withhold "
                         "markers on or outside either boundary or shared by multiple rows. Join French and English "
                         "common names. Retain planting years from 1901 through the release date when consistent with "
                         "any reported survey date. Omit street addresses, diameter and survey dates."),
    )
