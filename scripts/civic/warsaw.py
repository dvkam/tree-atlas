"""Warsaw tree entries in the Polish General Directorate for Environmental Protection register."""

import xml.etree.ElementTree as ET
from collections import Counter

from . import annotate_shared, data, fetch, require, stage, tree

GDOS = "https://sdi.gdos.gov.pl/wfs"
SOURCE = "https://www.gov.pl/web/gdos/dostep-do-danych-geoprzestrzennych"
BASE = GDOS + "?service=WFS&request=GetFeature&version=2.0.0&typeNames=GDOS:PomnikiPrzyrodyPunktowe"
QUERY = BASE + "&outputFormat=application/json&srsName=EPSG:4326&sortBy=gid"
QUERY += "&propertyName=gid,kodinspire,typ,podtyp,obiekt,fop_id,gatunek,geom"
PREFIX = "PL.ZIPOP.1393.PP.1465011."
RECORD = "https://crfop.gdos.gov.pl/CRFOP/widok/viewpomnikprzyrody.jsf?fop=" + PREFIX + "1629"
PAGE = 15000


def check(log):
    for number in (471, 485):
        catalog = data(log, f"https://api.dane.gov.pl/1.4/datasets/{number}")["data"]["attributes"]
        require(catalog["license_name"] == "CC0 1.0" and not catalog["license_condition_custom_description"],
                "Review Polish register reuse conditions")
    require(GDOS in fetch(log, SOURCE).decode(), "Verify register endpoint")
    caps = ET.fromstring(fetch(log, GDOS + "?service=WFS&request=GetCapabilities"))
    require(caps.findtext(".//{*}AccessConstraints") == "brak" and caps.findtext(".//{*}Fees") == "brak",
            "Review WFS reuse restrictions")
    require("Warszawa (gmina miejska)" in fetch(log, RECORD).decode(), "Review municipal code 1465011")


def total(log):
    node = ET.fromstring(fetch(log, BASE + "&resultType=hits"))
    return int(node.attrib["numberMatched"])


def feature(item, stats):
    props, geom = item["properties"], item["geometry"]
    coords = geom["coordinates"]
    if geom["type"] == "MultiPoint":
        require(len(coords) == 1, "Review multi-part monument points")
        stats["singlePointArrays"] += 1
        coords = coords[0]
    else:
        require(geom["type"] == "Point", "Unexpected monument geometry")
    common, _, scientific = props["gatunek"].strip().partition(" - ")
    notes = []
    if not scientific:
        require(common.endswith("(Rhododendron luteum)"), "Review register plant labels")
        common, scientific = common.removesuffix(" (Rhododendron luteum)"), "Rhododendron luteum"
        notes.append("The register classifies this azalea as a tree entry.")
    if props["typ"] == "wieloobiektowy":
        stats["groupMembers"] += 1
        notes.append("This point belongs to a multi-object natural monument. Other entries can share its tag.")
    else:
        require(props["typ"] == "jednoobiektowy", "Review register object type")
    return tree(str(props["gid"]), *coords, scientific=scientific, common=common, tag=props["kodinspire"], notes=notes)


def acquire(root, compressed=False):
    log, features = [], []
    check(log)
    n = total(log)
    require(n > 100000, "Review Polish register size")
    previous, stats = -1, Counter()
    for start in range(0, n, PAGE):
        page = data(log, QUERY + f"&count={PAGE}&startIndex={start}")
        require(page["crs"]["properties"]["code"] == "4326" and len(page["features"]) == min(PAGE, n-start),
                "Review WFS projection or truncation")
        for item in page["features"]:
            p = item["properties"]
            require(p["gid"] > previous, "WFS IDs must increase")
            previous = p["gid"]
            if not (p["kodinspire"] or "").startswith(PREFIX):
                continue
            stats["municipality"] += 1
            if p["obiekt"] == "drzewo":
                features.append(feature(item, stats))
        print(f"{start + len(page['features']):,}/{n:,} Polish monument features", flush=True)
    require(total(log) == n and len(features) > 2000, "Review WFS totals")
    stats["monuments"] = len({f["properties"]["atlas"]["tag"] for f in features})
    annotate_shared(features)
    return stage(
        root, "warsawregister", features, len(features), (20.81, 52.07, 21.3, 52.39), log, compressed=compressed,
        targetId="wup2025-pl-3660", city="Warsaw (natural monuments)", country="Poland",
        aliases=["Warsaw", "Warszawa"], scope="study", url=SOURCE,
        licence="CC0 1.0", licenceUrl="https://creativecommons.org/publicdomain/zero/1.0/",
        attribution=("Generalna Dyrekcja Ochrony Środowiska, Centralny Rejestr Form Ochrony Przyrody. "
                     "Warsaw tree entries selected and adapted by Tree Atlas."),
        coverage=("Trees listed as natural monuments in Warsaw. Individual points belonging to groups or avenues "
                  "can share a monument reference. This selection omits non-tree objects."),
        identity="Point-layer gid within this release. kodinspire is the searchable monument reference.",
        upstreamCount=n, selection=stats,
        coordinateReferenceSystem="WFS GeoJSON requested as EPSG:4326, longitude and latitude. No repositioning.",
        transformations=("Read all national point-layer rows in increasing gid order between matching WFS totals. "
                         "Select kodinspire prefix PL.ZIPOP.1393.PP.1465011. and obiekt = drzewo. "
                         "Unwrap only single-position MultiPoints. Split gatunek into Polish and scientific names. "
                         "Retain group membership warnings. Exclude monument titles and legal dates."),
    )
