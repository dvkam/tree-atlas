"""CC BY field observations distributed through the GBIF Asia IPT."""

import csv
import io
import json
import math
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from dataclasses import dataclass
from datetime import date

from . import CC_BY, boundary, fetch, note_shared, select, stage, tree


@dataclass(frozen=True)
class Survey:
    title: str
    key: str
    doi: str
    resource: str
    version: str
    digest: str


HAT = Survey(
    "Hyderabad Annual Tree Biodiversity Survey - 2024", "a9c678ab-e764-4f40-aadf-d605ce122ceb",
    "10.15468/6z2par", "wwf-india-hat-biodiversity-survey-2024", "1.2",
    "f3c6b42c869f35f163ea44cc1f059aa3a5516ae846b6910c333de14d8c7304f8",
)
SEASON = Survey(
    "SeasonWatch - Tree Phenology Dataset (India)", "d85d848d-791e-4055-bda5-32c16619ab21",
    "10.15468/kdtw96", "seasonwatch-ncfindia", "1.8",
    "bd081c50a6aebd90bd191b8525762b929b97c058b97273f7ac9adab1451b5079",
)
MAPS = "https://raw.githubusercontent.com/datameet/Municipal_Spatial_Data/9b4d1c2ece54cdeb6f5e8bad9ccad7844f783b17/"
BY_SA = "https://creativecommons.org/licenses/by-sa/2.5/in/"


@dataclass(frozen=True)
class City:
    path: str
    digest: str
    wards: int
    count: int
    area: str
    bounds: tuple


CITIES = {
    "bengaluru": City("Bangalore/BBMP_oldWards.geojson", "06263e1a1e72fc58844a635c0b95e490962321e8489b476f2379771ce5128633",
                      198, 2732, "2012 BBMP wards", (77.42, 12.80, 77.80, 13.16)),
    "chennai": City("Chennai/Wards.geojson", "2dff80b6f514e644b9a428696909216e9d22aedd07c8ebab33192ec9e3cb1ab2",
                    201, 516, "Transparent Chennai ward map", (80.13, 12.83, 80.35, 13.25)),
    "mumbai": City("Mumbai/BMC_Wards.geojson", "f8472efd6bfd6c845a9d8c540c675ea41c173c03de61e8475353cd0dc8242f10",
                   24, 1460, "24 BMC wards", (72.77, 18.88, 73.00, 19.29)),
    "pune": City("Pune/pune-electoral-wards_2022.geojson", "0142d5477e5a18a7b2e03a1ef0184c0b2df1a41c728b2d2f4cb2a930573c6bb2",
                 58, 1786, "2022 electoral wards", (73.65, 18.36, 74.11, 18.69)),
}


def occurrences(requests, source):
    meta = json.loads(fetch(requests, "https://api.gbif.org/v1/dataset/" + source.key))
    endpoint = "https://cloud.gbif.org/asia/archive.do?r=" + source.resource
    if not (
        meta["doi"] == source.doi and meta["title"] == source.title and meta["version"] == source.version
        and meta["license"].replace("http:", "https:") == CC_BY + "legalcode"
        and any(e["type"] == "DWC_ARCHIVE" and e["url"] == endpoint for e in meta["endpoints"])
    ):
        raise ValueError(f"Review GBIF catalogue rights and version for {source.title}")
    data = fetch(requests, endpoint + "&v=" + source.version, source.digest)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        xml = ET.fromstring(archive.read("eml.xml"))
        if (xml.attrib["packageId"] != source.key + "/v" + source.version
                or xml.findtext("dataset/title") != source.title
                or not any(link.get("url", "").endswith("creativecommons.org/licenses/by/4.0/legalcode")
                           for link in xml.iter("ulink"))):
            raise ValueError("Review archive metadata and attribution")
        with io.TextIOWrapper(archive.open("occurrence.txt"), encoding="utf-8", newline="") as stream:
            seen = set()
            for row in csv.DictReader(stream, delimiter="\t", strict=True):
                key = row["occurrenceID"]
                if not key or key in seen:
                    raise ValueError("Missing or repeated occurrenceID")
                seen.add(key)
                yield row


def position(row):
    if (row["geodeticDatum"], row["countryCode"], row["individualCount"],
        row["occurrenceStatus"], row["basisOfRecord"]) != ("WGS84", "IN", "1", "present", "HumanObservation"):
        raise ValueError("Expected one observed individual in India")
    x, y = float(row["decimalLongitude"]), float(row["decimalLatitude"])
    if not (-180 <= x <= 180 and -90 <= y <= 90):
        raise ValueError("Invalid geographic point")
    return x, y


def hat_tree(row):
    if row["county"] != "Hyderabad" or row["eventDate"] != "2024-02-10" or row["id"] != row["eventID"]:
        raise ValueError("Unexpected Hyderabad event")
    x, y = position(row)
    notes = []
    name = row["scientificName"].strip()
    if name == "Plantae" and row["taxonRank"] == "Kingdom":
        name = None
        notes.append("Identified only to kingdom Plantae.")
    elif not name or row["taxonRank"] != "Species":
        raise ValueError("Unknown plant identification rank")
    accuracy = row["coordinateUncertaintyInMeters"]
    if not accuracy:
        notes.append("The survey did not report coordinate uncertainty. Marker withheld.")
        x = y = None
    elif not math.isfinite(float(accuracy)) or float(accuracy) <= 0:
        raise ValueError("Invalid uncertainty")
    elif float(accuracy) > 100:
        notes.append(f"Reported uncertainty {accuracy} m exceeds the 100 m display limit. Marker withheld.")
        x = y = None
    else:
        notes.append(f"Reported coordinate uncertainty {accuracy} m.")
    # occurrenceID contains a constant 202401 prefix. It is not the event identifier.
    return tree(row["occurrenceID"], x, y, scientific=name, observedAt=row["eventDate"], notes=notes)


def hyderabad(root):
    requests = []
    counts = Counter()
    features = []
    for row in occurrences(requests, HAT):
        counts[row["kingdom"]] += 1
        if row["kingdom"] == "Plantae":
            features.append(hat_tree(row))
    if counts != {"Plantae": 753, "animalia": 214} or sum(bool(f["geometry"]) for f in features) != 398:
        raise ValueError("Unexpected Hyderabad survey composition")
    note_shared(features)
    return stage(
        root, "hyderabad", features, 753, (78.25, 17.30, 78.60, 17.55), requests,
        scope="study", url="https://doi.org/" + HAT.doi, licence="CC BY 4.0", licenceUrl=CC_BY,
        attribution="Vaishnav R D, Tampal F (2025). Hyderabad Annual Tree Biodiversity Survey - 2024, v1.2. WWF-India via GBIF. Adapted by Tree Atlas.",
        coverage=(
            "WWF-India tree survey on 10 February 2024 across the Hyderabad area, including outlying sites. "
            "134 plants lack a species identification. Locations with missing uncertainty or uncertainty above 100 m are withheld."
        ),
        identity="Darwin Core occurrenceID for each plant. Release only.",
        sourceUpdatedAt="2025-03-06", upstreamCount=sum(counts.values()),
        coordinateReferenceSystem="WGS84 decimalLongitude, decimalLatitude. No inferred or adjusted positions.",
        transformations=(
            "Keep individual plants attributed to Hyderabad by the study and omit 214 animal observations. "
            "No administrative clipping. Omit addresses, observer and associated animal fields. "
            "Withhold 322 city-centre points (31.25 km uncertainty), nine other coarse points and 24 without uncertainty."
        ),
    )


def latest(rows):
    """Deduplicate visits, not coordinates. Reject changes within a registered tree."""
    selected = {}
    changed = set()
    total = 0
    prefix = "urn:ncf:epe:seasonwatch:"
    for row in rows:
        total += 1
        key = row["organismID"].removeprefix(prefix)
        if (not row["organismID"].startswith(prefix) or not key
                or row["kingdom"] != "Plantae" or row["license"] != CC_BY + "legalcode"):
            raise ValueError("Review registered tree identity and licence")
        x, y = position(row)
        values = (x, y, row["vernacularName"], row["scientificName"], row["coordinateUncertaintyInMeters"])
        if values[4] not in ("10", "110"):
            raise ValueError("Unexpected SeasonWatch uncertainty")
        day = row["eventDate"]
        if not values[2].strip() or not values[3].strip() or date.fromisoformat(day).isoformat() != day:
            raise ValueError("Invalid SeasonWatch date or name")
        if key in selected and selected[key][0] != values:
            changed.add(key)
        if key not in selected or selected[key][1] < day:
            selected[key] = (values, day)
    # One organismID ends in 2e+05. It could be rounded. Never coerce it to 200000.
    malformed = {key for key in selected if not re.fullmatch(r"[0-9]+", key)}
    return [(key, values, day) for key, (values, day) in selected.items()
            if key not in changed and key not in malformed and values[4] == "10"], {
        "observations": total, "organisms": len(selected), "inconsistent": len(changed), "malformed": len(malformed),
    }


def seasonwatch(root):
    requests = []
    trees, audit = latest(occurrences(requests, SEASON))
    if audit != {"observations": 957050, "organisms": 240067, "inconsistent": 242, "malformed": 1} or len(trees) != 185553:
        raise ValueError("Unexpected SeasonWatch population")
    xy = [(v[0], v[1]) for _, v, _ in trees]
    used = set()
    for city, config in CITIES.items():
        evidence = requests.copy()
        url = MAPS + config.path
        data = json.loads(fetch(evidence, url, config.digest))
        if data["crs"]["properties"]["name"] != "urn:ogc:def:crs:OGC:1.3:CRS84":
            raise ValueError("Unexpected ward map CRS")
        mask, selection = select(boundary(data["features"], config.wards), xy)
        features = []
        for keep, (key, (x, y, common, scientific, _), day) in zip(mask, trees, strict=True):
            if not keep:
                continue
            if key in used:
                raise ValueError("SeasonWatch organism selected for multiple cities")
            used.add(key)
            notes = []
            if key in {"95086", "197742", "199897"}:
                x = y = None
                notes.append("Reported position conflicts with mapped water cover. Marker withheld.")
            features.append(tree(key, x, y, common, scientific, observedAt=day, notes=notes))
        note_shared(features)
        yield stage(
            root, city, features, config.count, config.bounds, evidence,
            scope="study", url="https://doi.org/" + SEASON.doi, licence="CC BY 4.0", licenceUrl=CC_BY,
            attribution=(
                "SeasonWatch Citizen Scientist Network (2026), Tree Phenology Dataset (India), v1.8. "
                "Nature Conservation Foundation via GBIF. Selected by Tree Atlas using DataMeet India ward maps."
            ),
            coverage=(
                f"Volunteer observations inside the {config.area}. One latest date per registered tree. "
                "Only positions with 10 m stated uncertainty qualify. Repeated coordinates and duplicate registrations are possible."
            ),
            identity="Numeric suffix of organismID (urn:ncf:epe:seasonwatch:). Release only. Visits have separate occurrence IDs.",
            upstreamCount=audit["observations"], sourceUpdatedAt="2026-10-05",
            coordinateReferenceSystem="WGS84 decimalLongitude, decimalLatitude compared to GeoJSON CRS84 polygons.",
            transformations=(
                "Exclude malformed IDs, inconsistent labels, positions or uncertainty, then the 110 m class. "
                "Select strictly inside the inset union of wards. Do not copy polygons or ward attributes. "
                "Retain latest observation date, scientific and common names and registration ID. Omit observer fields."
            ),
            population={**audit, "eligible": len(trees)},
            boundary={"source": url, "licenceUrl": BY_SA, "features": config.wards, **selection},
        )
