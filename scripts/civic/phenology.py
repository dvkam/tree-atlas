"""Read the same SeasonWatch version used by the earlier four ward studies."""

import csv
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from datetime import date

from . import CC_BY, data, fetch, require

DOI = "10.15468/kdtw96"
TITLE = "SeasonWatch - Tree Phenology Dataset (India)"
KEY = "d85d848d-791e-4055-bda5-32c16619ab21"
ENDPOINT = "https://cloud.gbif.org/asia/archive.do?r=seasonwatch-ncfindia"
VERSION = "1.8"
DIGEST = "bd081c50a6aebd90bd191b8525762b929b97c058b97273f7ac9adab1451b5079"
LICENCE = CC_BY["licenceUrl"] + "legalcode"
# Conservative bounding boxes of the Bengaluru, Chennai, Mumbai and Pune
# ward selections in scripts/asia/india.py. Disjointness is checked per point.
WARD_EXTENTS = (
    (77.42, 12.80, 77.80, 13.16),
    (80.13, 12.83, 80.35, 13.25),
    (72.77, 18.88, 73.00, 19.29),
    (73.65, 18.36, 74.11, 18.69),
)


def occurrences(log):
    meta = data(log, "https://api.gbif.org/v1/dataset/" + KEY)
    require(meta["doi"] == DOI and meta["title"] == TITLE and meta["version"] == VERSION
            and meta["license"].replace("http:", "https:") == LICENCE
            and any(e["type"] == "DWC_ARCHIVE" and e["url"] == ENDPOINT for e in meta["endpoints"]),
            "Review GBIF catalogue rights and version")
    raw = fetch(log, ENDPOINT + "&v=" + VERSION, DIGEST)
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        xml = ET.fromstring(archive.read("eml.xml"))
        require(xml.attrib["packageId"] == KEY + "/v" + VERSION and xml.findtext("dataset/title") == TITLE
                and any(link.get("url", "").endswith("creativecommons.org/licenses/by/4.0/legalcode")
                        for link in xml.iter("ulink")), "Review archive metadata and attribution")
        with io.TextIOWrapper(archive.open("occurrence.txt"), encoding="utf-8", newline="") as stream:
            seen = set()
            for row in csv.DictReader(stream, delimiter="\t", strict=True):
                key = row["occurrenceID"]
                require(key and key not in seen, "Missing or repeated occurrenceID")
                seen.add(key)
                yield row


def position(row):
    require((row["geodeticDatum"], row["countryCode"], row["individualCount"],
             row["occurrenceStatus"], row["basisOfRecord"]) == ("WGS84", "IN", "1", "present", "HumanObservation"),
            "Expected one observed individual in India")
    x, y = float(row["decimalLongitude"]), float(row["decimalLatitude"])
    require(-180 <= x <= 180 and -90 <= y <= 90, "Invalid geographic point")
    return x, y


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
                or row["kingdom"] != "Plantae" or row["license"] != LICENCE):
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


