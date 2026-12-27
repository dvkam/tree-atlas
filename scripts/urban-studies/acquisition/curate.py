"""Conservative row-level omissions and separate species-name screening for publication review."""

import json
from collections import Counter

from acquire import ROOT
from sensitive import lookup, records

# Exact origin strings on reviewed candidate records. A contributor may still
# have intended to tag a tree. The public subset errs on the side of omission.
REASON = {
    "дарахтони омехта": "The map label names mixed trees. Individual identity is unclear.",
    "Дарахтони омехта": "The map label names mixed trees. Individual identity is unclear.",
    "planta mosaico flor amarilla": "The label appears to describe a flowering mosaic plant.",
    "Мертвое дерево": "The species label describes a dead tree.",
    "Caldeira vazia": "The species label describes an empty tree pit.",
    "Caldeira vasia": "The species label appears to describe an empty tree pit.",
    "flower pots": "The map label describes flower pots.",
    "AIPCA Church": "The map label identifies a church. Tree identity is unclear.",
    "Punto inicial": "The map label identifies a starting point. Tree identity is unclear.",
    "Bamboo Trail (Start)": "The label marks a trail endpoint.",
    "Bamboo Trail (end)": "The label marks a trail endpoint.",
    "Pelantar Brazilian Nut": "The map label may identify a platform.",
    "Teres Bunga Raya": "The map label may identify a terrace.",
    "Две магнолије у Ботићевој": "The map label names two magnolias.",
    "Ясени Тотлебена": "The map label names a group of ash trees.",
    "Madroño;Mango;Almendro;Papaturro;Capulín": "The local species label lists several different taxa.",
    "Delonix regiaBauhinia forficata": "The species field joins two distinct binomials.",
    "Vitis vinifera": "The label identifies a climbing vine.",
    "Wisteria floribunda": "The label identifies a climbing vine.",
    "Actinidia arguta": "The label identifies a climbing vine.",
    "Bamboo": "A bamboo label does not establish a single tree.",
    "Lignum Vitae Tree": "Potentially sensitive species named by the contributor.",
}
MANUAL = {
    "4363700205": "The single unlabelled position in this high-Arctic settlement lacks supporting evidence of an individual tree.",
    "8727991427": "The single Old Christmas Tree label outside the settlement may refer to a landmark. Individual tree status is unverified.",
    "4383631926": "The position falls in a neighbouring district in the geographic spot check.",
    "9258717794": "The map label identifies a wildlife roosting area.",
}


def classify(r):
    if r[0] in MANUAL:
        return MANUAL[r[0]]
    if r[4] and any(k in r[4] for k in ("+", ";")):
        return "The species field names multiple taxa."
    for v in [r[4], r[5], r[6], *r[8].values()]:
        if v in REASON:
            return REASON[v]
    return None


def write_atomic(name, obj):
    path = ROOT / name
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(path)


def curate():
    species = json.loads((ROOT / "wikidata" / "species.json").read_text())
    exclusions = []
    sensitivity = []
    total = Counter()
    for key, r in records():
        item = {"targetId": key, "node": r[0]}
        why = classify(r)
        if key == "wup2025-my-1893":
            why = "The position falls in Selangor outside the Putrajaya federal territory."
        if why:
            exclusions.append({**item, "reason": why})
            continue
        total[key] += 1
        for label in r[4:6]:
            risk = next(
                (
                    (item, status)
                    for item, status in species.get(lookup(label), [])
                    if status in ("Q219127", "Q96377276")
                ),
                None,
            )
            if risk:
                item_id, status = risk
                sensitivity.append(
                    {
                        **item,
                        "reason": "The mapped label matches a species with a conservation risk flag.",
                        "taxon": item_id,
                        "status": status,
                    }
                )
                break
    write_atomic("exclusions.json", exclusions)
    write_atomic("sensitivity.json", sensitivity)
    print(len(exclusions), "omissions", Counter(e["targetId"] for e in exclusions))
    print(len(sensitivity), "optional sensitivity records")
    print(
        "Locations with no records after sensitivity screen:",
        [k for k, n in Counter(e["targetId"] for e in sensitivity).items() if n == total[k]],
    )


if __name__ == "__main__":
    curate()
