"""North American Socrata inventories with dataset-specific checks."""

from collections import Counter
from datetime import datetime, timezone

from . import annotate_shared, data, fetch, require, stage, text, tree

CALGARY = "https://data.calgary.ca"
AUSTIN = "https://data.austintexas.gov"
CALGARY_TERMS = CALGARY + "/d/Open-Data-Terms/u45n-7awa"
AUSTIN_TERMS = "https://datahub.austintexas.gov/stories/s/ranj-cccq"
ACK = "Contains information licensed under the Open Government Licence – City of Calgary."
PAGE = 25000


def snapshot(log, host, uid, key, extra=""):
    meta = data(log, host + f"/api/views/{uid}.json")
    query = host + f"/resource/{uid}.json?$select=count(*),count(distinct%20{key})" + extra
    summary, = data(log, query)
    total = int(summary["count"])
    require(total == int(summary["count_distinct_" + key.lstrip(":")]), "Review source identities")
    return meta, (total, meta["rowsUpdatedAt"], summary)


def calgary_snapshot(log):
    meta, audit = snapshot(log, CALGARY, "tfs4-3wwa", "wam_id", ",count(point),count(distinct%20point)")
    info = meta["metadata"]["custom_fields"]
    fields = {c["fieldName"]: c.get("description", "") for c in meta["columns"]}
    require(info["License/Attribution"]["License URL"] == CALGARY_TERMS and meta["attribution"] == "The City of Calgary"
            and info["Geospatial Information"]["Map Projection"] == "EPSG:4326 WGS84"
            and "centimeters" in fields["dbh_cm"] and "1.4 m" in fields["dbh_cm"]
            and audit[0] == int(audit[2]["count_point"]), "Review Calgary ownership, fields and positions")
    groups = data(log, CALGARY + "/resource/tfs4-3wwa.json?$select=asset_type,count(*)&$group=asset_type")
    categories = {r["asset_type"]: int(r["count"]) for r in groups}
    require(set(categories) == {"TREE", "SHRUB", "STUMP"} and sum(categories.values()) == audit[0]
            and categories["TREE"] > 400000, "Review Calgary asset categories")
    return (*audit, categories)


def calgary_rows(log, before):
    size, _, summary, categories = before
    previous = ""
    seen = set()
    counts = Counter()
    query = CALGARY + "/resource/tfs4-3wwa.json?$select=wam_id,asset_type,tree_asset_cd,common_name,genus,species,cultivar,dbh_cm,point"
    for start in range(0, size, PAGE):
        rows = data(log, query + f"&$order=wam_id&$limit={PAGE}&$offset={start}")
        require(len(rows) == min(size-start, PAGE), "Review Calgary page length")
        for r in rows:
            key = r["wam_id"]
            require(previous < key and r["point"]["type"] == "Point", "Check Calgary order and positions")
            previous = key
            x, y = r["point"]["coordinates"]
            seen.add((x, y))
            counts[r["asset_type"]] += 1
            if r["asset_type"] != "TREE":
                continue
            genus, species, cultivar = (text(r.get(k)) for k in ("genus", "species", "cultivar"))
            require(genus or not (species or cultivar), "Review scientific label without genus")
            label = " ".join(filter(None, [genus, species, f"‘{cultivar}’" if cultivar else None]))
            dbh = float(r.get("dbh_cm", "0"))
            require(0 <= dbh <= 300, "Review Calgary diameter")
            yield tree(key, x, y, tag=key, common=r.get("common_name"), scientific=label,
                       location=text(r.get("tree_asset_cd")),
                       **({"diameterAtBreastHeight": f"{r['dbh_cm']} cm"} if dbh else {}))
        print(f"{start + len(rows):,}/{size:,} Calgary assets", flush=True)
    require(int(summary["count_distinct_point"]) == len(seen) and counts == categories
            and before == calgary_snapshot(log), "Calgary source changed or precision lost")


def calgary(root, compressed=False):
    log = []
    terms = fetch(log, CALGARY_TERMS).decode()
    require(ACK in terms and "Open Government Licence" in terms, "Review Calgary acknowledgement")
    before = calgary_snapshot(log)
    return stage(
        root, "calgary", calgary_rows(log, before), before[3]["TREE"], (-114.37, 50.79, -113.84, 51.27), log,
        compressed=compressed, targetId="wup2025-ca-1126", city="Calgary", country="Canada", aliases=[],
        scope="study", url=CALGARY + "/d/tfs4-3wwa", licence="Open Government Licence – City of Calgary",
        licenceUrl=CALGARY_TERMS, attribution=ACK + " Parks and Open Spaces, Public Trees. Adapted by Tree Atlas.",
        coverage=("Public land assets classified as trees by the City of Calgary. This selection omits shrubs "
                  "and stumps. Some entries have only a genus or no plant name."),
        identity="wam_id as release key and searchable tag. tree_asset_cd identifies the community and park.",
        upstreamCount=before[0], sourceUpdatedAt=datetime.fromtimestamp(before[1], timezone.utc).date().isoformat(),
        assetCategories=before[3], coordinateReferenceSystem="Socrata point, WGS 84 longitude and latitude.",
        transformations=("Read all rows in increasing wam_id order. Check page sizes, category totals, distinct keys "
                         "and points, and update time before and after the download. Keep only asset_type TREE. "
                         "Join genus, species and quoted cultivar without inferring missing components. Retain positive "
                         "diameters measured around 1.4 m above ground. Omit asset dates, valuations and staff fields."),
    )


def austin_snapshot(log):
    meta, audit = snapshot(log, AUSTIN, "wrik-xasw", ":id")
    fields = {c["fieldName"]: c.get("description", "") for c in meta["columns"]}
    require(meta["license"]["name"] == "Public Domain" and AUSTIN_TERMS in meta["description"]
            and "4.5-feet" in fields["diameter"] and "inches" in fields["diameter"]
            and "Common species name" in fields["species"] and audit[0] >= 60000,
            "Review Austin terms, units and survey coverage")
    return audit


def austin(root, compressed=False):
    log = []
    terms = fetch(log, AUSTIN_TERMS).decode()
    require("public domain" in terms and "Attribution When Using the Data" in terms, "Review Austin terms and credit")
    before = austin_snapshot(log)
    endpoint = AUSTIN + "/resource/wrik-xasw.json?$select=:id,geometry,species,diameter&$order=:id"
    rows = data(log, endpoint + f"&$limit={before[0]+1}")
    require(len(rows) == before[0] and before == austin_snapshot(log), "Austin source changed")
    features, omissions = [], Counter()
    for r in rows:
        key = r[":id"]
        require(r["geometry"]["type"] == "Point" and key.startswith("row-"), "Review Austin keys and geometry")
        name, notes = text(r.get("species")), []
        dbh = float(r["diameter"])
        require(0 <= dbh <= 155, "Review Austin diameter")
        if name in ("Stump", "Dead") or (name and name.startswith("Vacant")):
            omissions[name] += 1
            notes.append(f"The inventory lists {name}. No current tree is inferred.")
            name, dbh = None, 0
        elif name and name.lower().startswith("tbd"):
            notes.append(f"The species field reads {name}. Identification unresolved.")
            name = None
        elif name in ("Other Tree", "Unknown", "Unidentifiable Tree"):
            notes.append("The source identifies the tree as " + name + ".")
            name = None
        x, y = r["geometry"]["coordinates"]
        if x > -97.5:
            notes.append("This point lies east of the main Austin cluster. Its published position is unchanged.")
        features.append(tree(
            key, x, y, common=name, notes=notes,
            **({"diameterAtBreastHeight": f"{dbh:g} in at 4.5 ft"} if dbh else {}),
        ))
    annotate_shared(features)
    return stage(
        root, "austin", features, before[0], (-98.0, 30.1, -97.3, 30.55), log, compressed=compressed,
        targetId="wup2025-us-6051", city="Austin (2013–20)", country="United States", aliases=["Austin", "Austin, TX"],
        scope="full", url=AUSTIN + "/d/wrik-xasw", licence="Public domain (City of Austin)", licenceUrl=AUSTIN_TERMS,
        attribution=("City of Austin, Texas. Austin Climate Action and Resilience, Urban Forest Program. "
                     "Tree Inventory via data.austintexas.gov. Adapted by Tree Atlas."),
        coverage=("Multiple public-tree surveys from 2013 through March 2020. Includes vacant sites, stumps "
                  "and outlying points. The city warns that records can repeat and coverage is incomplete."),
        identity="Socrata :id for each row in this release. The service supplies no permanent tree ID.",
        siteLabels=omissions, coordinateReferenceSystem=("Use the published geographic Point geometry. "
            "Separate fields labelled latitude and longtitude include projected values and are excluded."),
        transformations=("Compare full row counts, distinct row IDs and update timestamp before and after one ordered "
                         "request. Keep supplied common names. Treat unclassified labels as unknown and omit dimensions "
                         "for stumps, vacant and dead entries. Display positive measured diameters in inches at 4.5 ft."),
    )
