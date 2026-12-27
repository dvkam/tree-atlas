"""Reproducible 10 km SeasonWatch studies. Uses the same checked v1.8 archive as the ward studies."""

import json
from pathlib import Path

from . import CC_BY, annotate_shared, require, stage, tree
from .phenology import DOI, WARD_EXTENTS, latest, occurrences
from .water import inspect, point_hash

HERE = Path(__file__).parent
CENTERS = json.loads((HERE / "seasonwatch.json").read_text(encoding="utf-8"))
GEONAMES = "https://www.geonames.org/"
WUP = "https://population.un.org/wup/"


def selection(config, organisms, used, previous, geod):
    lon, lat = config["center"]
    require(geod.inv(lon, lat, *config["checkPosition"])[2] < 5000, "Review urban search centre")
    selected = []
    for key, values, day in organisms:
        x, y, common, scientific, uncertainty = values
        # A conservative prefilter for India. The final distance is geodesic.
        if abs(x - lon) >= 0.2 or abs(y - lat) >= 0.2:
            continue
        require(uncertainty == "10", "Unreviewed precision class")
        if geod.inv(lon, lat, x, y)[2] + int(uncertainty) >= 10000:
            continue
        require(key not in used, "Registration used by two studies")
        require(all(not (w <= x <= e and s <= y <= n) for w, s, e, n in previous),
                "Review possible overlap with an existing ward study")
        used.add(key)
        selected.append((key, x, y, common, scientific, day))
    require(len(selected) == config["count"], "Unexpected SeasonWatch population")
    return selected


def acquire(root, compressed=False, verify_water=False, *, only=None):
    from pyproj import Geod

    if only is not None:
        require(only and set(only) <= CENTERS.keys(), "Unknown SeasonWatch study")
    geod, used, log = Geod(ellps="WGS84"), set(), []
    checks = json.loads((HERE / "seasonwatch-water.json").read_text(encoding="utf-8"))
    organisms, audit = latest(occurrences(log))
    require(audit == {"observations": 957050, "organisms": 240067, "inconsistent": 242, "malformed": 1}
            and len(organisms) == 185553, "Review registration identity and uncertainty")
    previous = WARD_EXTENTS
    results = []
    for key, config in CENTERS.items():
        name = config["name"]
        selected = selection(config, organisms, used, previous, geod)
        points = {(x, y) for _, x, y, *_ in selected}
        water = checks[key]
        require(len(points) == water["positions"] == config["positions"] and point_hash(points) == water["pointsSha256"],
                "SeasonWatch positions changed. Repeat the water check.")
        if only is not None and key not in only:
            continue
        if verify_water:
            require(inspect(points) == water, "Unexpected WorldCover values")
        features = []
        masked = set(map(tuple, water["withhold"]))
        require(masked.issubset(points), "Unexpected withheld position")
        for identity, x, y, common, scientific, day in selected:
            notes = []
            if (x, y) in masked:
                x = y = None
                notes.append("Reported position conflicts with mapped water cover. Marker withheld.")
            features.append(tree(identity, x, y, common=common, scientific=scientific, observedAt=day, notes=notes))
        annotate_shared(features)
        lon, lat = config["center"]
        results.append(stage(
            root, key, features, config["count"], (lon - .2, lat - .2, lon + .2, lat + .2), log,
            compressed=compressed, targetId=config["targetId"], city=name + " (SeasonWatch)", country="India",
            aliases=[name, *config["aliases"]], scope="study", url="https://doi.org/" + DOI, **CC_BY,
            attribution=("SeasonWatch Citizen Scientist Network (2026), Tree Phenology Dataset (India), v1.8. "
                         "Nature Conservation Foundation via GBIF. Adapted by Tree Atlas. "
                         "Centre checks use UN DESA, World Urbanization Prospects 2025 and GeoNames (CC BY 4.0)."),
            coverage=(f"Volunteer observations within a 10 km circle around {name}. The circle can include nearby "
                      "communities. One latest observation per registration with 10 m stated uncertainty. "
                      "Several registrations may describe the same tree."),
            identity=("Numeric suffix of organismID (urn:ncf:epe:seasonwatch:). Release only. "
                      "Visits have separate occurrence IDs."),
            upstreamCount=audit["observations"], sourceUpdatedAt="2026-10-05",
            coordinateReferenceSystem="Published WGS 84 longitude and latitude. WGS 84 geodesic distances.",
            transformations=("Discard malformed IDs and registrations with inconsistent names, coordinates or "
                             "uncertainty, then exclude the 110 m class. Keep a registration if its distance "
                             "plus 10 m is strictly below 10 km. Check disjointness against all other circles "
                             "and the four existing ward-study extents. Omit contributor and address data. "
                             "Mask a position if the entire 5 × 5 WorldCover window is permanent water."),
            population={**audit, "eligible": len(organisms)},
            selection={"radiusMeters": 10000, "center": config["center"], "centerSource": config["centerSource"],
                       "source": WUP, "geonamesUrl": GEONAMES + config["geonames"] + "/",
                       "checkPosition": config["checkPosition"], "geonamesLicence": CC_BY["licenceUrl"]},
            worldCover={"source": "https://doi.org/10.5281/zenodo.7254221", "version": "2021 v200",
                        "credit": "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) "
                                  "processed by ESA WorldCover consortium.",
                        "licenceUrl": CC_BY["licenceUrl"], **water},
        ))
    return results
