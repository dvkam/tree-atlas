"""Offline tests, no network requests or credentials required."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlparse

import acquire
import audit
import plan
import query

CITY = {
    "id": "sample-a",
    "longitude": 10,
    "latitude": 20,
    "iso2": "ZZ",
    "name": "Test",
    "capital": True,
    "over_million": False,
}


def tree(i, x=10, y=20, **tags):
    return {
        "id": i,
        "type": "node",
        "lon": x,
        "lat": y,
        "version": 2,
        "user": "omit",
        "uid": 888,
        "changeset": 111,
        "tags": {"natural": "tree", "description": "omit", **tags},
    }


def fixture(counts, nodes, **kwargs):
    elements = [{"type": "count", "tags": {"nodes": str(n), "total": str(n)}} for n in counts]
    return acquire.compact(
        dict(
            version=0.6,
            osm3s={"timestamp_osm_base": "2026-01-02T03:04:05Z"},
            elements=elements + nodes,
            **kwargs,
        )
    )


def extract(counts, nodes, r=2000, wider=True, **kwargs):
    return acquire.reduce_response(
        fixture(counts, nodes, **kwargs), CITY["id"], [10, 20], r, wider, "2026-01-02T03:05:06.000Z"
    )


class SampleTests(unittest.TestCase):
    def test_scoped_query(self):
        src = urlparse(query.url(20, 10))
        self.assertEqual(src.netloc, "overpass-api.de")
        self.assertEqual(src.scheme, "https")
        statement = parse_qs(src.query)["data"][0]
        self.assertIn('node["natural"="tree"](around:2000,20,10)', statement)
        self.assertIn("count(nodes)<25", statement)
        self.assertIn("count(nodes)>5000", statement)
        self.assertNotIn("around:5000", query.query(20, 10, 200, False))
        self.assertNotIn("around:1000", query.query(20, 10, 200, False))

    def test_complete_reduction(self):
        n1 = tree(
            4,
            species="Acer campestre",
            genus="Acer",
            name="Map tree",
            ref="XY-5",
            **{
                "species:zh": "田野槭",
                "species:pt-BR": "Árvore",
                "common_name": "Field maple",
                "species:wikidata": "Q123",
                "name:fr": "omit",
                "tag": "omit",
                "email": "omit",
            },
        )
        s = extract([0, 1], [n1])
        self.assertEqual(
            s["rows"],
            [
                [
                    "4",
                    2,
                    10,
                    20,
                    "Acer campestre",
                    "Acer",
                    "Map tree",
                    "XY-5",
                    {
                        "species:zh": "田野槭",
                        "species:pt-BR": "Árvore",
                        "common_name": "Field maple",
                    },
                ]
            ],
        )
        self.assertNotIn(b"omit", acquire.compact(s))
        self.assertEqual(s["radius"], 5000)
        self.assertEqual(s["allTreeNodes"], 1)

    def test_metadata_minimization(self):
        for text in [
            "https://example.com",
            "555 555 5555",
            "a@example.org",
            "<svg>",
            "x\ny",
            "x" * 129,
            "",
        ]:
            self.assertIsNone(acquire.label(text))
        self.assertIsNone(acquire.label("a+b#3", True))
        self.assertEqual(acquire.label(" 西瓜 "), "西瓜")

    def test_complete_empty(self):
        self.assertEqual(extract([0, 0], [])["rows"], [])
        self.assertEqual(extract([0], [], 250, False)["radius"], 250)

    def test_counts_are_checked(self):
        for counts, nodes in [
            ([1], []),
            ([1, 1], []),
            ([1], [tree(1)]),
            ([0, 2], [tree(1), tree(1)]),
            ([3, 1], [tree(1)]),
            ([6000, 7000, 0], []),
            ([], []),
        ]:
            with self.assertRaises(ValueError):
                extract(counts, nodes)
        with self.assertRaises(ValueError):
            extract([0, 0], [], remark="runtime error")

    def test_valid_shrinking(self):
        self.assertEqual(extract([7250, 1], [tree(7)])["radius"], 1000)
        self.assertEqual(extract([8320, 5320, 1], [tree(11)])["radius"], 500)

    def test_exclude_duplicates_and_flags(self):
        nodes = [
            tree(3),
            tree(1),
            tree(2, dead="yes"),
            tree(4, access="private"),
            tree(5, condition="stump"),
        ]
        s = extract([5, 5], nodes)
        self.assertEqual(s["rows"], [["1", 2, 10, 20, None, None, None, None, {}]])
        self.assertEqual(
            s["excluded"], {"duplicatePosition": ["3"], "lifecycle": ["2", "5"], "access": ["4"]}
        )
        self.assertEqual(s["allTreeNodes"], 5)

    def test_bad_locations_and_ids(self):
        for n in [
            tree(1, x=11),
            tree(0),
            tree(1, natural="wood"),
            tree(1, y=91),
            tree(1, x=float("nan")),
        ]:
            with self.assertRaises(ValueError):
                extract([1, 1], [n])
        self.assertLess(plan.distance(-179.999, 1, 179.999, 1), 250)

    def test_caps_for_close_centers(self):
        plan1 = plan.make([CITY, dict(CITY, id="sample-b", longitude=10.015)])
        self.assertFalse(plan1[CITY["id"]]["wider"])
        self.assertLess(plan1[CITY["id"]]["radius"], 800)
        with self.assertRaises(ValueError):
            plan.make([CITY, dict(CITY, id="sample-b")])

    def test_integrity(self):
        s = extract([1, 1], [tree(11)])
        with TemporaryDirectory() as work:
            folder = Path(work) / "samples"
            folder.mkdir()
            info = acquire.save(folder, s)
            recs, events = audit.inspect(folder.parent, [CITY])
            self.assertEqual((len(recs), events), (1, []))
            self.assertEqual(recs[0]["sha256"], info["sha256"])
            for key, wrong in [
                ("license", ""),
                ("center", [20, 10]),
                ("radius", 444),
                ("rows", []),
                ("sourceSha256", ""),
            ]:
                with self.assertRaises(ValueError):
                    audit.verify(
                        {**s, key: wrong}, CITY, plan.make([CITY])[CITY["id"]], set(), set()
                    )
            with self.assertRaises(ValueError):
                audit.verify(s, CITY, plan.make([CITY])[CITY["id"]], {"11"}, set())


if __name__ == "__main__":
    unittest.main()
