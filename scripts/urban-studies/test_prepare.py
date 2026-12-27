import gzip
import json
import unittest
from prepare import COLUMNS, LICENSE, adapt, digest, emit, field


class UrbanStudy(unittest.TestCase):
    def setUp(self):
        self.row = ["222", 1, 0.001, 0, None, None, None, None, {}]
        self.sample = dict(
            targetId="test", center=[0,0], columns=COLUMNS, license=LICENSE, radius=250,
            allTreeNodes=1, excluded={}, rows=[self.row], timestamp="2026-03-01T00:00:00Z",
            retrievedAt="2026-03-02T00:00:00Z", queries=[[250,1]],
            source="https://overpass-api.de/", sourceSha256="a"*64,
        )

    def convert(self, ids=None):
        raw=gzip.compress(emit(self.sample))
        info=dict(id="cityosm",city="Test",country="Test",targetId="test",center=[0,0],sha256=digest(raw))
        return adapt(info,raw,set() if ids is None else ids)

    def test_singleton(self):
        d,payload=self.convert()
        self.assertEqual(d["count"],1)
        self.assertTrue(d["bbox"][0] < 0 < d["bbox"][2])
        self.assertEqual(d["communitySha256"],digest(emit(self.sample)))
        item=json.loads(payload)["features"][0]
        self.assertEqual(item["geometry"]["coordinates"],[0.001,0])
        record=item["properties"]["atlas"]
        self.assertEqual(record["status"],"unknown")
        self.assertIsNone(record["observedAt"])
        self.assertIsNone(record["scientificName"])

    def test_placeholder_coordinate(self):
        self.row[2]=0
        with self.assertRaisesRegex(ValueError,"position"):
            self.convert()

    def test_excluded_node(self):
        self.sample.update(allTreeNodes=2,excluded={"individualReview":["222"]},review={"222":"Multiple trees"})
        with self.assertRaisesRegex(ValueError,"duplicate"):
            self.convert()

    def test_followup_radius(self):
        self.sample["radius"]=8000
        self.convert()
        self.sample["radius"]=8001
        with self.assertRaises(ValueError):
            self.convert()

    def test_corner_outside_circle(self):
        self.row[2:4]=[0.002,0.002]
        with self.assertRaisesRegex(ValueError,"outside study radius"):
            self.convert()

    def test_identity_across_cities(self):
        with self.assertRaisesRegex(ValueError,"duplicate"):
            self.convert({"222"})

    def test_total(self):
        self.sample["allTreeNodes"]=3
        with self.assertRaisesRegex(ValueError,"node accounting"):
            self.convert()

    def test_label(self):
        self.row[4:]=["Quercus robur;Acer rubrum",None,"Old oak",None,{"species:ja":"オーク"}]
        tree=field(self.row)["properties"]["atlas"]
        self.assertIsNone(tree["scientificName"])
        self.assertEqual(tree["commonName"],"オーク")
        self.assertIn("Name on the map: Old oak",tree["qualityNotes"])
        self.row[4:]=[None,"Quercus",None,"REF-2",{}]
        genus=field(self.row)["properties"]["atlas"]
        self.assertEqual(genus["scientificName"],"Quercus")
        self.assertEqual(genus["tag"],"REF-2")
        self.assertIn("Genus only. Species unknown.",genus["qualityNotes"])


if __name__=="__main__":
    unittest.main()
