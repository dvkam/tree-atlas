"""Public ArcGIS point inventories. Bracket every traversal with full object-ID sets."""

from collections import Counter

from . import CC_BY, annotate_shared, data, require, stage, text, tree

CATALOG = "https://www.arcgis.com/sharing/rest/content/items/"
DC = "f6c3c04113944f23a7993f2e603abaf2"
DDOT = "https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Urban_Tree_Canopy/MapServer/23"
NCC = "c60634aad7e84314a4a0431a885474ed"
CAPITAL = "https://services2.arcgis.com/WLyMuW006nKOfa5Z/arcgis/rest/services/Remarkable_Trees_view2/FeatureServer"
OGL = "https://open.canada.ca/en/open-government-licence-canada"


def catalogue(log, item, owner, title, url, grant):
    meta = data(log, CATALOG + item + "?f=json")
    require((meta["owner"], meta["title"], meta["url"]) == (owner, title, url)
            and grant in meta["licenseInfo"], f"Review rights and publisher for {item}")


def inventory(log, url, fields, minimum, oid="OBJECTID"):
    meta = data(log, url + "?f=json")
    require(meta["geometryType"] == "esriGeometryPoint" and set(fields).issubset({f["name"] for f in meta["fields"]}),
            f"Review fields or geometry at {url}")
    limit = min(2000, meta["maxRecordCount"])
    base = url + "/query?f=json&where=1%3D1"

    def ids():
        count = data(log, base + "&returnCountOnly=true")["count"]
        raw = data(log, base + "&returnIdsOnly=true")
        values = sorted(raw["objectIds"])
        require(raw["objectIdFieldName"].lower() == oid.lower() and
                len(values) == len(set(values)) == count and count >= minimum, "Review ArcGIS identity or total")
        return values

    before = ids()

    def pages():
        query = base + "&outFields=" + ",".join(fields) + "&outSR=4326&orderByFields=" + oid
        for offset in range(0, len(before), limit):
            response = data(log, query + f"&resultRecordCount={limit}&resultOffset={offset}")
            require(response["geometryType"] == "esriGeometryPoint"
                    and response["spatialReference"]["wkid"] == 4326, "Unexpected ArcGIS CRS or geometry")
            features = response["features"]
            require([f["attributes"][oid] for f in features] == before[offset:offset + limit],
                    "ArcGIS changed during acquisition or returned a truncated page")
            for f in features:
                point = f.get("geometry")
                yield f["attributes"], (point["x"], point["y"]) if point else (None, None)
            if offset % (10 * limit) == 0:
                print(f"{len(features)+offset:,}/{len(before):,} ArcGIS records", flush=True)
        require(ids() == before, "ArcGIS object-ID set changed")

    return len(before), pages()


def washingtondc(root, compressed=False):
    log = []
    catalogue(log, DC, "DCGISopendata", "Urban Forestry Street Trees", DDOT, "Creative Commons Attribution 4.0")
    count, rows = inventory(log, DDOT, ["OBJECTID", "SCI_NM", "CMMN_NM", "FACILITYID", "WARD", "TBOX_STAT"], 175000)
    statuses = Counter()

    def features():
        placeholders = {"other (see notes)", "unknown", "vacant", "open", "n/a", "stump"}
        for row, (x, y) in rows:
            status = text(row["TBOX_STAT"])
            statuses[status or "blank"] += 1
            scientific, common = text(row["SCI_NM"]), text(row["CMMN_NM"])
            notes = []
            if x is not None and not (-77.14 <= x <= -76.9 and 38.78 <= y <= 39.01):
                notes.append("This source point is outside the Washington city view. Its position is unchanged.")
            if scientific == "No Tree" or common == "No Tree":
                require(scientific in (None, "No Tree") and common in (None, "No Tree"),
                        "Review conflicting Washington site labels")
                notes.append("The source identifies this site as No Tree.")
                scientific = common = None
            if scientific and scientific.lower() in placeholders:
                notes.append("Source scientific name field contains " + scientific + ".")
                scientific = None
            if common and common.lower() in placeholders:
                common = None
            yield tree(
                str(row["OBJECTID"]), x, y, tag=text(row["FACILITYID"]), scientific=scientific, common=common,
                location=f"Ward {row['WARD']}" if row["WARD"] else None,
                notes=notes, **({"sourceStatus": status} if status else {}),
            )

    return stage(
        root, "washingtondc", features(), count, (-77.14, 38.78, -76.75, 39.13), log, compressed=compressed,
        viewBounds=[-77.14, 38.78, -76.9, 39.01],
        city="Washington, D.C.", country="United States", aliases=["Washington DC", "District of Columbia"],
        scope="full", url="https://www.arcgis.com/home/item.html?id=" + DC, **CC_BY,
        attribution=("District Department of Transportation, Urban Forestry Division. "
                     "Urban Forestry Street Trees via Open Data DC. Adapted by Tree Atlas."),
        coverage=("DDOT street-tree sites include retired, open and proposed sites and some points in Maryland. "
                  "The publisher status describes the tree box and does not establish that a tree is still there."),
        identity="ArcGIS OBJECTID. The searchable FACILITYID is a site label. Release only.",
        coordinateReferenceSystem="Published point geometry requested in EPSG:4326, longitude and latitude.",
        treeBoxStatuses=statuses,
        transformations=("Read all rows of layer 23. Match ascending OBJECTID pages to the complete set of IDs and "
                         "verify the set and total again at the end. Use ward and tree box status. "
                         "Omit address, notes, images, dates and measurements. Leave placeholder names unclassified."),
    )


def ottawa(root, compressed=False):
    log = []
    catalogue(log, NCC, "NCC_CCN", "NCC Remarkable Trees", CAPITAL, OGL)
    fields = ["OBJECTID", "SPECIES", "NAME_EN", "NAME_FR", "SECTOR"]
    count, rows = inventory(log, CAPITAL + "/0", fields, 150)
    features = []
    for row, (x, y) in rows:
        names = list(dict.fromkeys(filter(bool, [text(row["NAME_EN"]), text(row["NAME_FR"])])))
        features.append(tree(str(row["OBJECTID"]), x, y, scientific=row["SPECIES"],
                             common=" / ".join(names), location=text(row["SECTOR"])))
    annotate_shared(features)
    return stage(
        root, "ottawa", features, count, (-76.1, 45.25, -75.45, 45.65), log, compressed=compressed,
        city="Ottawa–Gatineau (NCC)", country="Canada", aliases=["Ottawa", "Gatineau", "National Capital Region"],
        scope="study", url="https://www.arcgis.com/home/item.html?id=" + NCC,
        licence="Open Government Licence – Canada 2.0", licenceUrl=OGL,
        attribution=("National Capital Commission – Commission de la capitale nationale, NCC Remarkable Trees. "
                     "Contains information licensed under the Open Government Licence – Canada. Adapted by Tree Atlas."),
        coverage=("The National Capital Commission’s selection of remarkable trees in Ottawa and the wider "
                  "capital region, including sites in Quebec. The original compilation dates to 2020."),
        identity="ArcGIS OBJECTID on layer 0. Release only.",
        coordinateReferenceSystem="Published point geometry requested in EPSG:4326, longitude and latitude.",
        transformations=("Keep the complete NCC point layer across both provinces. Match all object IDs and totals "
                         "before and after retrieval. Combine English and French common names. Retain the sector "
                         "code without interpretation. Omit descriptions, media and links."),
    )
