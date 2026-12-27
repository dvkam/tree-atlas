"""FY2024 metropolitan roads strictly within two municipalities of western Tokyo."""

import csv
import io
import json
import zipfile

from . import CC_BY, boundary, check_page, fetch, select, stage, tree

CATALOGUE = "https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029"
CKAN = "https://catalog.data.metro.tokyo.lg.jp/api/3/action/"
CSV = "https://www.opendata.metro.tokyo.lg.jp/kensetsu/tokyo_tama_gairoju.csv"
RESOURCE = "033acc60-dd24-402a-9f98-67e7fbdd1ec8"
BOUNDARY = "https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html"
ARCHIVE = "https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2026/N03-20260101_13_GML.zip"
CITIES = {
    "hachioji": ("八王子市", "13201", 12638, (139.15, 35.59, 139.44, 35.73)),
    "machida": ("町田市", "13209", 5298, (139.26, 35.49, 139.52, 35.64)),
}


def adapt(number, row, xy, city):
    if row["type"] not in ("高木", "中木") or not row["route"].isdigit() or not row["name"].strip():
        raise ValueError(f"Unexpected Tama record {number}")
    road = row["route_type"] + row["route"]
    location = " · ".join(filter(None, (city, row["route_name"], row["route_nickname"], road)))
    name = row["name"].strip()
    if name == "枯木":
        raise ValueError("Check non-living site status")
    notes = ["The publisher recorded 不明 (unknown)."] if name == "不明" else []
    return tree(f"{number:06d}", *xy, None if notes else name, notes=notes, location=location)


def acquire(root):
    requests = []
    package = json.loads(fetch(requests, CKAN + "package_show?id=t000014d2000000029"))["result"]
    resource, = [r for r in package["resources"] if r["id"] == RESOURCE]
    if not (package["license_id"] == "CC-BY-4.0" and package["license_url"] == CC_BY + "deed.ja"
            and package["organization"]["title"] == "東京都建設局" and resource["url"] == CSV
            and resource["name"] == "街路樹（都道：多摩地域）" and resource["format"] == "CSV"
            and all(name in resource["description"].partition("令和６年度調査：")[2].strip().split("、")
                    for name, *_ in CITIES.values())):
        raise ValueError("Review Tama data and licence")
    counts = json.loads(fetch(requests, CKAN + f"datastore_search?resource_id={RESOURCE}&limit=1"))["result"]
    check_page(fetch(requests, BOUNDARY), "オープンデータ（CC_BY_4.0）", "JGD2011", "N03-20260101_13_GML.zip")
    data = fetch(requests, ARCHIVE, "94f10b26256566db970dd74b09d614f059c1e8a432f9244ac9c4add76c32ff16")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        areas = json.loads(archive.read("N03-20260101_13.geojson"))
    if areas["crs"]["properties"]["name"] != "urn:ogc:def:crs:EPSG::6668":
        raise ValueError("Changed boundary CRS")
    data = fetch(requests, CSV, "d96aefffa04acdeaef3782c6cf667442b68c11bf38fa0548c8d66df4ef36dda6")
    rows = list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True))
    xy = [(float(r["longitude"]), float(r["latitude"])) for r in rows]
    invalid = [i for i, (x, y) in enumerate(xy, 1) if not (138 < x < 140 and 35 < y < 36)]
    if not (len(rows) == counts["total"] == 83875 and counts["total_was_estimated"] is False
            and counts["resource_id"] == RESOURCE and len(invalid) == 7):
        raise ValueError("Recheck Tama totals and coordinate anomalies")
    used = set()
    for city, (label, code, count, bounds) in CITIES.items():
        area = boundary([
            f for f in areas["features"]
            if f["properties"]["N03_007"] == code and f["properties"]["N03_004"] == label
        ], 1)
        mask, audit = select(area, xy)
        features = []
        for i, keep in enumerate(mask):
            if keep:
                if xy[i] in used or i + 1 in invalid:
                    raise ValueError("Unexpected overlap or invalid position")
                used.add(xy[i])
                features.append(adapt(i + 1, rows[i], xy[i], label))
        yield stage(
            root, city, features, count, bounds, requests, scope="study",
            url=CATALOGUE, licence="CC BY 4.0", licenceUrl=CC_BY + "deed.ja",
            attribution=(
                f"Tree Atlas は以下の著作物を編集・加工して利用しています。街路樹（都道：多摩地域）"
                f"（東京都・東京都建設局）、国土数値情報（行政区域データ 2026年・{label}、国土交通省）。"
            ),
            coverage=(
                f"FY2024 metropolitan road plantings in {label}, including shrubs. The selection excludes "
                "a narrow strip inside the city boundary. Dimensions have no confirmed units. No planting dates supplied."
            ),
            terms="https://portal.data.metro.tokyo.lg.jp/terms/", upstreamCount=len(rows),
            sourceUpdatedAt=resource["last_modified"], invalidLongitudes=invalid,
            identity="One-based CSV record number in the full Tama feed, excluding the header. Release only.",
            coordinateReferenceSystem=(
                "Published longitude and latitude in degrees. Datum unspecified. Compared directly to "
                "MLIT JGD2011 polygons (EPSG:6668) in GeoJSON longitude, latitude order."
            ),
            transformations=(
                "Keep points strictly inside the inward-buffered polygon. No axis repairs or inferred dimensions. "
                "Combine Japanese municipality, road and route labels. Exclude 不明 from species search."
            ),
            boundary={"source": BOUNDARY, "code": code, "licenceUrl": CC_BY, **audit},
        )
