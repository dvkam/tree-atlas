"""Overpass tree node query, returning complete snapshots or explicit counts."""

from urllib.parse import urlencode

MAX_NODES = 5000
BASE = "https://overpass-api.de/api/interpreter"


def query(y, x, r=2000, wider=True, limit=MAX_NODES):
    """Emit complete counts for all tested circles, with geometry and version at the last radius."""

    def nodeset(r):
        return f'node["natural"="tree"](around:{r},{y},{x});out count;'

    q = "[out:json][timeout:35];" + nodeset(r)
    if wider:
        q += "if (count(nodes)<25) {" + nodeset(5000) + "}"
    while r > 250:
        r //= 2
        q += "if (count(nodes)>" + str(limit) + ") {" + nodeset(r) + "}"
    return q + "if (count(nodes)<=" + str(limit) + ") {out meta;}"


def url(y, x, r=2000, wider=True):
    return BASE + "?" + urlencode({"data": query(y, x, r, wider)})
