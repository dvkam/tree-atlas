"""Taipei and Taoyuan protected-tree registers, independent of street-tree feeds."""

import csv
import io
import json
import math
from dataclasses import dataclass

from . import UNKNOWN, check_page, fetch, note_shared, stage, tree

OGDL = "https://data.gov.tw/license"
NOTICE = (
    "此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，"
    "使用者於遵守本條款各項規定之前提下，得利用之。"
)


@dataclass(frozen=True)
class Register:
    city: str
    number: int
    title: str
    publisher: str
    csv: str
    digest: str
    header: str
    count: int
    bounds: tuple
    coverage: str


TAIPEI = Register(
    "taipei", 121274, "臺北市受保護樹木", "臺北市政府文化局",
    "https://data.taipei/api/dataset/d9d1140b-c2c3-405f-8dd1-7b87b00f6f53/resource/a7c2db0d-8b6e-42b2-bdcc-ae69a6797e1d/download",
    "9d5e16c859589f1a82bac6cfa7be998c8759841278e7848207607dad6cff7904",
    "樹木編號 樹種名稱 樹種學名 樹胸徑寬度公尺 樹胸圍長度公尺 地址 緯度 經度 地理位置名稱 管理單位 英文名",
    3874, (121.45, 24.94, 121.68, 25.22),
    "Protected trees only, including private sites. Catalogue coverage spans 2011–23. "
    "Rounded points can represent several trees. A record does not imply public access.",
)
TAOYUAN = Register(
    "taoyuan", 26129, "桃園市受保護樹木資料", "桃園市政府農業局",
    "https://opendata.tycg.gov.tw/api/dataset/25bbcd34-16a8-4c4e-a341-4666cd0db5b4/resource/64ead2ac-24d0-48b5-8c4d-8ea4deec0baf/download",
    "0806e55515baaae3fcea7be4c900adf743a08597da4431ae61740e0b42f2e1fa",
    "樹木編號 樹種 區域 地址 GPS緯度 GPS經度 樹高_公尺 胸高直徑_公尺 胸高樹圍_公尺",
    595, (120.98, 24.70, 121.49, 25.13),
    "Protected trees across 13 districts. Catalogue coverage spans 2018–24. "
    "Coordinates are approximate. Some sites are restricted or private.",
)


def metres(raw):
    value = float(raw)
    if not math.isfinite(value) or value <= 0:
        raise ValueError("Invalid tree dimension")
    return {"kind": "value", "value": value, "unit": "m"}


def adapt(register, row):
    notes = []
    if register == TAIPEI:
        key, common, scientific, diameter, girth, _, lat, lon, location, _, _ = row
        height = UNKNOWN
        if key in {"4118", "4741", "4745"}:
            notes.append("The reported point is close to the city boundary. The register assigns it to Taipei.")
        if key == "4717":
            notes.append("The point falls near a waterway. Its location is uncertain, so the marker is withheld.")
            lon = lat = None
    else:
        key, common, district, _, lat, lon, size, diameter, girth = row
        location = district + "區"
        if not key.startswith(location):
            raise ValueError("Taoyuan tree code and district disagree")
        height = metres(size)
        scientific = None
    key = key.strip()
    if not common.strip() or not key:
        raise ValueError("Missing protected tree number or name")
    circumference = metres(girth)
    if not 1 <= circumference["value"] / metres(diameter)["value"] <= 10:
        notes.append("Reported circumference is less than the diameter or over ten times as large. Check the original units.")
    x, y = (None, None) if lon is None else (float(lon), float(lat))
    return tree(key, x, y, common.strip(), scientific.strip() if scientific else None,
                notes=notes, tag=key, height=height, location=location.strip() or None,
                diameterAtBreastHeight=diameter + " m", circumference=circumference)


def acquire(root):
    for reg in (TAIPEI, TAOYUAN):
        requests = []
        url = f"https://data.gov.tw/dataset/{reg.number}"
        check_page(fetch(requests, url), reg.title, reg.publisher, "政府資料開放授權條款-第1版")
        check_page(fetch(requests, OGDL), "附件：顯名聲明", NOTICE)
        catalog = json.loads(fetch(requests, f"https://data.gov.tw/api/v2/rest/dataset/{reg.number}"))
        info = catalog["result"]
        if not (catalog["success"] and info["title"] == reg.title and info["datasetId"] == reg.number
                and info["license"] == "1" and info["cost"] == "free"
                and [(d["resourceFormat"], d["resourceCharacterEncoding"], d["resourceDownloadUrl"])
                     for d in info["distribution"]] == [("CSV", "UTF-8", reg.csv)]):
            raise ValueError("Review Taiwanese government catalogue, licence and fields")
        data = fetch(requests, reg.csv, reg.digest)
        rows = csv.reader(io.StringIO(data.decode("utf-8-sig"), newline=""), strict=True)
        if next(rows) != reg.header.split():
            raise ValueError("Unexpected protected-tree schema")
        features = [adapt(reg, row) for row in rows]
        note_shared(features)
        yield stage(
            root, reg.city, features, reg.count, reg.bounds, requests,
            scope="full", upstreamCount=reg.count, url=url, sourceUpdatedAt=info["modifiedDate"],
            sourceCoverage=[info["coverageStartedDate"], info["coverageEndedDate"]],
            licence="Open Government Data License 1.0", licenceUrl=OGDL,
            attribution=f"{reg.publisher} [2026] [{reg.title} · {reg.number}, CSV {reg.digest[:12]}] {NOTICE}",
            coverage=reg.coverage, identity="Trimmed 樹木編號, unique in this file. No persistence assumed.",
            coordinateReferenceSystem="Published longitude and latitude in degrees. Datum unspecified.",
            transformations=(
                "Keep label, tree number, site category or district and published metre units. "
                "Omit addresses and managers. Do not derive girth from diameter. "
                + ("Withhold the uncertain point for tree 4717." if reg == TAIPEI else "No scientific name supplied.")
            ),
        )
