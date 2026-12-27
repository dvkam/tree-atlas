"""Exercise the receipt export with invented sample metadata and no downloads."""

import csv
import gzip
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from receipts import make_receipts


class ReceiptTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dest = self.root / "receipts.csv"

    def stage(self, name="primary", count=3, omit=1):
        path = self.root / name
        (path / "samples").mkdir(parents=True)
        sample = dict(
            targetId="example", timestamp="2025-01-01", retrievedAt="2025-01-02",
            sourceSha256="a" * 64, radius=5000, center=[4, 51], queries=[[2000], [5000]],
            allTreeNodes=count + 2, rows=[["internal"]] * count,
        )
        data = gzip.compress(json.dumps(sample).encode())
        (path / "samples" / "example.json.gz").write_bytes(data)
        for file, rows in (("exclusions", [{"targetId": "example"}] * omit), ("sensitivity", [])):
            (path / f"{file}.json").write_text(json.dumps(rows), encoding="utf-8")
        return path

    def test_followup_stays_separate(self):
        stages = [self.stage(), self.stage("followup", 10, 2)]
        make_receipts(stages, self.dest)
        with self.dest.open(encoding="utf-8", newline="") as stream:
            rows = list(csv.DictReader(stream))
        self.assertEqual([(r["stage"], r["afterReview"]) for r in rows],
                         [("primary", "2"), ("secondary", "8")])
        self.assertEqual(rows[0]["initialRadius"], "2000")
        self.assertEqual(rows[0]["radius"], "5000")
        self.assertNotIn("internal", self.dest.read_text(encoding="utf-8"))
        with self.assertRaises(FileExistsError):
            make_receipts(stages, self.dest)

    def test_missing_sample(self):
        folder = self.stage()
        (folder / "sensitivity.json").write_text('[{"targetId":"other"}]', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "missing snapshots"):
            make_receipts([folder], self.dest)
        self.assertFalse(self.dest.exists())

    def test_overcount(self):
        folder = self.stage(omit=4)
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            make_receipts([folder], self.dest)
        self.assertFalse(self.dest.exists())

    def test_duplicate_window(self):
        folder = self.stage() / "samples"
        (folder / "second.json.gz").write_bytes((folder / "example.json.gz").read_bytes())
        with self.assertRaisesRegex(ValueError, "multiple"):
            make_receipts([folder.parent], self.dest)
        self.assertFalse(self.dest.exists())


if __name__ == "__main__":
    unittest.main()
