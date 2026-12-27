"""CC BY civic acquisitions from Ireland and Italy. Requires GDAL with XLS support and pyproj."""

import csv
import io
import re
import subprocess
from collections import Counter
from datetime import date
from tempfile import NamedTemporaryFile

from . import CC_BY, UNKNOWN, annotate_shared, data, fetch, require, stage, text, tree

MASAF = "https://www.masaf.gov.it/flex/cm/pages/"
CATALOG = MASAF + "ServeBLOB.php/L/IT/IDPagina/11260"
GUIDE = MASAF + "ServeAttachment.php/L/IT/D/2%252F9%252Fd%252FD.3146afc210b984b558bc/P/BLOB%3AID%3D11273/E/pdf?mode=download"
REGIONS = {
    "rome": ("Roma", "Rome", "Lazio", 210, 19, 64, 6, (12.2, 41.65, 12.85, 42.12),
             "1%252F2%252F8%252FD.922c2ef86bfb0eb97b42",
             "c210e430f42698cc23288b0195af6a2a49c82dc028aa5be082e2d36f7739e683"),
    "naples": ("Napoli", "Naples", "Campania", 409, 7, 52, 7, (14.1, 40.78, 14.4, 40.94),
               "1%252F6%252F2%252FD.ebffe2d46d49a7712b63",
               "3d777ba1145ca7bb28c2b514dd4c38e1f1242a47932bf19161d4f3e2b64455a8"),
}
DCC = ("https://data.smartdublin.ie/dataset/9db57181-c6e7-4069-b9ec-d7d316ace784/resource/"
       "1ad731c9-4377-43c8-9d7f-942723a9e3cf/download/tree.shapefile.zip")


def ogr(source, layer, *options):
    output = subprocess.check_output(["ogr2ogr", "-f", "CSV", "/vsistdout/", source, layer, *options])
    return list(csv.DictReader(io.StringIO(output.decode("utf-8-sig"), newline=""), strict=True))


def degrees(value):
    match = re.fullmatch(r"(\d+)° (\d+)' (\d+(?:,\d+)?)''", value)
    require(match, f"Unexpected DMS angle {value}")
    d, m, s = match.groups()
    sec = float(s.replace(",", "."))
    require(int(m) < 60 and sec < 60, "Invalid DMS minutes or seconds")
    return round(int(d) + int(m) / 60 + sec / 3600, 9)


def measure(value, unit):
    if re.fullmatch(r"\d+(?:,\d+)?", value):
        n = float(value.replace(",", "."))
        if n > 0:
            return dict(kind="value", value=n, unit=unit)
    return UNKNOWN


def italy(root, key, compressed=False):
    local, name, region, total, removed, count, groups, bounds, file_id, sha = REGIONS[key]
    log = []
    url = MASAF + "ServeAttachment.php/L/IT/D/" + file_id + "/P/BLOB%3AID%3D11260/E/xls?mode=download"
    page = fetch(log, CATALOG).decode("cp1252")
    require(url in page and region + " 23/11/2026" in page and "CC BY 4.0" in page
            and "creativecommons.org/licenses/by/4.0/" in page, "Review MASAF listing and licence")
    fetch(log, GUIDE, "7699be78b8faebf1a802e92ba1981f5f81b0da305a91d426e8cc9b8d0323cf7b")
    with NamedTemporaryFile(dir=root, suffix=".xls") as book:
        book.write(fetch(log, url, sha))
        book.flush()
        active = ogr(book.name, "Alberi Monumentali " + region.upper())
        deleted = ogr(book.name, "Eliminazioni")
    require(len(active) == len({row["ID SCHEDA"] for row in active}) == total and len(deleted) == removed,
            f"Review {region} workbook structure")
    features = []
    observed_groups = 0
    for row in active:
        if row["COMUNE"] != local:
            continue
        x, y = degrees(row["LONGITUDINE SU GIS"]), degrees(row["LATITUDINE SU GIS"])
        prefix = "Insieme omogeneo di "
        name_label = row["SPECIE NOME SCIENTIFICO"]
        group = name_label.startswith(prefix)
        observed_groups += group
        notes = ["One register point represents a group. No group measurements are shown."] if group else []
        # Omit locality labels containing numbers because they can include residential addresses.
        locality = " ".join(row["LOCALITÀ"].split())
        features.append(tree(
            row["ID SCHEDA"], x, y, tag=row["ID SCHEDA"], scientific=name_label.removeprefix(prefix),
            common=row["SPECIE NOME VOLGARE"], location=None if re.search(r"\d", locality) else text(locality),
            height=UNKNOWN if group else measure(row["ALTEZZA (m)"], "m"),
            circumference=UNKNOWN if group else measure(row["CIRCONFERENZA FUSTO (cm)"], "cm"), notes=notes,
        ))
    require(observed_groups == groups, "Review the group labels")
    annotate_shared(features)
    return stage(
        root, key, features, count, bounds, log, compressed=compressed,
        city=name, country="Italy", aliases=[local], scope="study", url=CATALOG, **CC_BY,
        attribution=(f"Ministero dell’agricoltura, della sovranità alimentare e delle foreste (MASAF), "
                     f"Elenco degli alberi monumentali d’Italia, {region}, 23/11/2026. Adapted by Tree Atlas."),
        coverage=(f"Monumental trees in {name} on the Italian register dated 23 November 2026. "
                  f"{groups} entries represent groups, each shown at its published position."),
        identity="ID SCHEDA on the active worksheet. Release only.",
        sourceUpdatedAt="2026-11-23", upstreamCount=total, removedSheetCount=removed,
        coordinateReferenceSystem=("Published GIS angles in degrees, minutes and seconds, treated as WGS 84 "
                                   "in accordance with the ministry’s Allegato 4 GPS instructions."),
        transformations=(f"Read the complete {region} active sheet using GDAL XLS. Keep COMUNE = {local}. "
                         "Exclude the separate Eliminazioni worksheet. Convert decimal-comma angles to degrees. "
                         "Retain only positive single measurements of individual entries. Strip the group "
                         "prefix from names and flag the group. Omit localities containing digits."),
    )


def dimension(label):
    if not label:
        return UNKNOWN
    m = re.fullmatch(r"(\d+) (?:to) (\d+)m|(\d+)-(\d+)m \(Diameter\)", label)
    if m:
        lo, hi = m.groups()[:2] if m[1] else m.groups()[2:]
        return dict(kind="range", min=int(lo), max=int(hi), unit="m")
    if label == "Up to 3m (Diameter)":
        return dict(kind="range", min=0, max=3, unit="m")
    m = re.fullmatch(r"Over (\d+)m(?: \(Diameter\))?", label)
    require(m, f"Unrecognised DCC measurement {label}")
    return dict(kind="over", value=int(m[1]), unit="m")


def dublin(root, compressed=False):
    from pyproj import Transformer

    log = []
    listing = data(log, "https://data.gov.ie/api/3/action/package_show?id=tree-dcc")["result"]
    require(listing["license_id"] == "CC-BY-4.0" and DCC in {r["url"] for r in listing["resources"]},
            "Review Dublin City Council licence and distribution")
    raw = fetch(log, DCC, "6859b5f8dfcb714f86f96519f9710984cb78684d28415ea6611556664351ea58")
    transformer = Transformer.from_crs(2157, 4326, always_xy=True)
    features = []
    anchors = Counter()
    with NamedTemporaryFile(dir=root, suffix=".zip") as archive:
        archive.write(raw)
        archive.flush()
        for layer, expected in (("pt", 15814), ("poly", 97)):
            rows = ogr("/vsizip/" + archive.name, "294202416244734" + layer,
                       "-select", "Ref,EntityType,Age,StemDiamet,Spread,Height,Species,Count,Inspection,Area",
                       *(["-lco", "GEOMETRY=AS_XY"] if layer == "pt" else []))
            require(len(rows) == expected, "Review DCC inventory size")
            counts = Counter(r["Ref"] for r in rows)
            repeats = [k for k in counts if counts[k] > 1]
            require(repeats == (["05XR"] if layer == "pt" else []), "Review DCC repeated references")
            for number, row in enumerate(rows, 1):
                require(row["EntityType"] == "Tree Inventory" and row["Ref"] and all(
                    v.isascii() for v in row.values()), "Review DCC labels or DBF encoding")
                notes = []
                key = layer + "-" + row["Ref"]
                if counts[row["Ref"]] > 1:
                    key += f"-{number}"
                    notes.append("Reference 05XR occurs twice at this point. It may be a duplicate.")
                if layer == "pt":
                    x, y = transformer.transform(float(row["X"]), float(row["Y"]), errcheck=True)
                    x, y = round(x, 8), round(y, 8)
                    if row["Area"].startswith("St Annes Park") and -6.21 < x < -6.15 and 53.35 < y < 53.40:
                        anchors["annes"] += 1
                    if row["Area"] == "Griffith Park" and -6.28 < x < -6.24 and 53.36 < y < 53.38:
                        anchors["griffith"] += 1
                    if row["Area"] == "Harold Cross Park":
                        notes.append("The reported position appears inconsistent with the park label.")
                else:
                    x = y = None
                    notes.append("The council supplies a polygon. No tree position is inferred.")
                count = row["Count"]
                if count != "1":
                    notes.append(f"Council count {count or 'missing'}. This entry may not describe one tree.")
                species = text(row["Species"])
                if species and species.startswith("Unknown"):
                    notes.append("Source identification is " + species + ".")
                    species = None
                inspected = text(row["Inspection"])
                if inspected and date.fromisoformat(inspected) > date(2024, 4, 29):
                    notes.append(f"Inspection date {inspected} follows the 2024 extract date and was excluded.")
                    inspected = None
                diameter = row["StemDiamet"]
                features.append(tree(
                    key, x, y, tag=row["Ref"], scientific=species, location=text(row["Area"]),
                    age=text(row["Age"]), height=dimension(row["Height"]), crown=dimension(row["Spread"]),
                    observedAt=inspected, notes=notes,
                    **({"diameterAtBreastHeight": diameter} if "(@1.5m)" in diameter else {}),
                ))
    require(anchors["annes"] >= 800 and anchors["griffith"] == 24, "Check Irish Transverse Mercator inference")
    annotate_shared(features)
    return stage(
        root, "dublin", features, 15911, (-6.5, 53.25, -6.05, 53.47), log, compressed=compressed,
        city="Dublin", country="Ireland", aliases=["Baile Átha Cliath", "Dublin City"], scope="full",
        url="https://data.gov.ie/dataset/tree-dcc", **CC_BY,
        attribution="Dublin City Council, Tree DCC (2024). Adapted by Tree Atlas.",
        coverage=("Dublin City Council’s 2024 Shapefile includes groups, zero counts and a repeated reference. "
                  "All 97 polygon entries are searchable without markers. The point projection is inferred."),
        identity=("Layer and Ref, with the original 1-based row on both points labelled 05XR. "
                  "The council reference is searchable. Release only."),
        coordinateReferenceSystem=("The archive omits its projection file. Irish Transverse Mercator (EPSG:2157) "
                                   "is inferred from metre ranges and checked against St Annes and Griffith parks. "
                                   "Converted to WGS 84 longitude and latitude with pyproj, rounded to 8 decimals."),
        transformations=("Read all 15,814 points and 97 polygons from the Shapefile. Use only ASCII fields. "
                         "No joins to the differently sized CSV. Preserve range and over classes, including only "
                         "labelled 1.5 m diameter classes. Retain inspection dates through 29 April 2024. "
                         "Omit staff, site address, tag free text, risk and contact fields. No polygon centroids."),
    )
