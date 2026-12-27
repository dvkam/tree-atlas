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
# Supplementary non-capital label review. Matching is literal, without botanical inference.
for label in ("Elephant Trees", "Palmeiras"):
    REASON[label] = "The map name is plural. A single tree is uncertain."
for label in (
    "MEDAS Middle East Software Systems",
    "Posto BR - Super Posto 200 Milhas",
    "tienda de Don Victor",
    "T-WORK SYSTEM CO.,LTD",
):
    REASON[label] = "The map label names a shop or business. Tree identity is unclear."
for label in (
    "Wollemi Pine",
    "Pau-Brasil",
    "银杏树",
    "红豆杉",
    "メタセコイア",
    "乳銀杏(苦竹のイチョウ)",
    "櫛田の銀杏",
    "イチョウ",
):
    REASON[label] = "Potentially sensitive species named by the contributor."
for label in (
    "Bananeira",
    "紫藤树",
    "芍药",
    "百合",
    "马兰花",
    "玉簪",
    "天人菊",
    "松果菊",
    "山葡萄",
    "金银花",
    "忍冬",
    "绣球",
    "アジサイ",
    "ハマナス",
):
    REASON[label] = "The local map name may describe an herb, vine or shrub."
for label in (
    "Narra1",
    "Kamagong",
    "Guijo",
    "Tindalo",
    "White-Lauan",
    "Yakal Saplungan",
    "Ahern's-Balok",
    "十王尊のオオイチョウ",
):
    REASON[label] = "Potentially sensitive species named by the contributor."
for label in ("紫藤(三百多岁)", "呉竹", "漢竹", "藤棚"):
    REASON[label] = "The local map name may describe bamboo, a vine or its support."
REASON["福田四区"] = "The map label names a district. Tree identity is unclear."
REASON["夫妻树"] = "The name appears to describe a pair of trees."
REASON["Muncipal Garden"] = "A garden name does not identify a single tree."
REASON["Trees"] = "The map label names multiple trees."
REASON["Shrub Vinca"] = "The name explicitly identifies a shrub."
MANUAL = {
    "10976628822": "A food court amenity label on the same node makes tree identity unclear.",
    "3390091918": "An artwork tag on the same node makes tree identity unclear.",
    "4178729022": "The label may identify a memorial rather than one tree.",
    "6124904364": "The name may refer to a person. Tree identity is unclear.",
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
