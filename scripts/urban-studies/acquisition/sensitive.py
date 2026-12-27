"""Conservative name-only screen for mapped species matching Wikidata P141 risk signals."""

import gzip
import json
import re
import time
from urllib import parse, request

from acquire import ROOT

UA = "TreeAtlas/1.0 (public biodiversity metadata study)"
BASE = "https://query.wikidata.org/sparql"


def lookup(k):
    if not k:
        return None
    m = re.match(r"^([a-zA-Z]+) ([a-zA-Z]{2,})(?: |$)", k)
    return m[1].capitalize() + " " + m[2].lower() if m else None


def records(folder=ROOT):
    for path in sorted((folder / "samples").glob("*.json.gz")):
        with gzip.open(path) as f:
            s = json.load(f)
        for row in s["rows"]:
            yield s["targetId"], row


def scan():
    registry = ROOT / "wikidata" / "species.json"
    registry.parent.mkdir(exist_ok=True)
    known = json.loads(registry.read_text()) if registry.exists() else {}
    names = (
        {
            lookup(k)
            for folder in (ROOT, ROOT / "followup")
            for _, r in records(folder)
            for k in r[4:6]
        }
        - {None}
        - set(known)
    )
    print("Names to check", len(names), flush=True)
    for i in range(0, len(names), 85):
        group = sorted(names)[i : i + 85]
        q = (
            """SELECT DISTINCT ?name ?taxon ?status WHERE {
            VALUES ?name { """
            + " ".join(json.dumps(k) for k in group)
            + """ }
            ?taxon wdt:P225 ?name; wdt:P141 ?status.
        }"""
        )
        url = BASE + "?" + parse.urlencode({"format": "json", "query": q})
        req = request.Request(url, headers={"User-Agent": UA})
        with request.urlopen(req, timeout=45) as resp:
            body = json.loads(resp.read(800000))
        for name in group:
            known[name] = []
        for row in body["results"]["bindings"]:
            name = row["name"]["value"]
            known[name].append([row[k]["value"].split("/")[-1] for k in ("taxon", "status")])
        registry.write_text(json.dumps(known, indent=2, sort_keys=True))
        print(i, len(body["results"]["bindings"]), flush=True)
        time.sleep(4)
    for name, pairs in known.items():
        if any(s in ["Q96377276", "Q219127"] for _, s in pairs):
            print(name, pairs)


if __name__ == "__main__":
    scan()
