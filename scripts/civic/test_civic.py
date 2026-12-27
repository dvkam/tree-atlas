"""Small offline regression tests for civic adapters and staging."""

import json
import runpy
import tempfile
import unittest
from collections import Counter
from datetime import date
from pathlib import Path
from unittest.mock import patch

from . import annotate_shared, canberra, europe, montreal, phenology, seasonwatch, stage, tree, warsaw, water
from .audit import stream_features


class Civic(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.log = [{"retrievedAt": "2026-12-27T00:00:00Z"}]
        self.extent = (-5, -5, 5, 5)

    def test_coverage_groups(self):
        downloader = runpy.run_path(str(Path(__file__).parents[1] / "download-civic.py"))
        first, later = set(downloader["CAPITALS"]), set(downloader["MILLION"])
        self.assertEqual(first, {"canberra", "dublin", "newdelhi", "ottawa", "rome", "warsawregister", "washingtondc"})
        self.assertFalse(first & later)
        self.assertEqual(first | later, set(downloader["ALL"]))
        self.assertEqual(first & seasonwatch.CENTERS.keys(), {"newdelhi"})

        def fake_study(root, compressed, verify_water, *, only):
            return [{"id": name} for name in sorted(only)]

        fake = {k: (lambda root, compressed, key=k: {"id": key}) for k in downloader["SOURCES"]}
        with patch.dict(downloader["SOURCES"], fake), patch.object(seasonwatch, "acquire", fake_study), \
                patch.object(europe, "italy", lambda root, key, compressed: {"id": key}):
            for keys in (first, later):
                downloader["acquire"](self.root, keys)
                document = json.loads((self.root / "civic-provenance.json").read_bytes())
                self.assertEqual({row["id"] for row in document["sources"]}, keys)
            with self.assertRaises(ValueError):
                downloader["acquire"](self.root, ["newdelhi", "seasonwatch"])

    def test_montreal_dates(self):
        as_of = date(2026, 12, 27)
        for planted, surveyed, expected in (("2020-05-01", "2024-06-30", 2020),
                                            ("0217-05-31", "", None), ("2029-01-01", "", None),
                                            ("2023-12-01", "2022-10-01", None), ("", "2020-01-01", None)):
            row = {"Date_Plantation": planted, "Date_Releve": surveyed}
            self.assertEqual(montreal.planting(row, as_of), expected)

    def test_bad_rows_leave_no_files(self):
        for rows in ([tree("a", 0, 0), tree("a", 1, 1)],
                     [tree("a", 0, 0), tree("b", 6, 6)],
                     [tree("a", 1, 1), tree("b", 1, 1)],
                     [tree("a", 0, 0)]):
            with self.assertRaises(ValueError):
                stage(self.root, "demo", rows, 2, self.extent, self.log)
            self.assertEqual(list(self.root.iterdir()), [])

    def test_hash_covers_plain_data_and_shared_positions(self):
        rows = [tree("a", 1, 1), tree("b", 1, 1), tree("c", 2, 2, common="Neem"), tree("d", None, None)]
        annotate_shared(rows)
        self.assertIn("qualityNotes", rows[0]["properties"]["atlas"])
        self.assertNotIn("qualityNotes", rows[2]["properties"]["atlas"])
        hashes = set()
        for compressed in (True, False):
            result = stage(self.root, "demo", rows, 4, self.extent, self.log, compressed=compressed)
            self.assertEqual(result["locatedCount"], 3)
            self.assertEqual(result["distinctPositions"], 2)
            self.assertEqual(result["namedCount"], 1)
            hashes.add(result["sha256"])
            path = self.root / (result["file"] + (".gz" if compressed else ""))
            self.assertEqual(list(stream_features(path, result["sha256"])), rows)
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                list(stream_features(path, "0" * 64))
        self.assertEqual(len(hashes), 1)

    def test_italian_angles_and_measurements(self):
        self.assertAlmostEqual(europe.degrees("12° 30' 3,6''"), 12.501)
        for label in ("41° 60' 1''", "41° 0' 60''", "410000"):
            with self.assertRaises(ValueError):
                europe.degrees(label)
        self.assertEqual(europe.measure("3,5", "m")["value"], 3.5)
        self.assertEqual(europe.measure("10 + 20", "m")["kind"], "unknown")

    def test_dublin_preserves_ranges(self):
        self.assertEqual(europe.dimension("3 to 6m"), dict(kind="range", min=3, max=6, unit="m"))
        self.assertEqual(europe.dimension("Over 12m (Diameter)"), dict(kind="over", value=12, unit="m"))
        with self.assertRaises(ValueError):
            europe.dimension("6 to 10ft")

    def test_canberra_unknown_name_and_status(self):
        row = ["TREE1", "STREET TREE", "Unknown sp.", "", "ACTIVE", "POINT (149.1 -35.2)"]
        result = canberra.record(row)
        self.assertIsNone(result["properties"]["atlas"]["scientificName"])
        self.assertEqual(result["properties"]["atlas"]["status"], "unknown")
        self.assertEqual(result["geometry"]["coordinates"], [149.1, -35.2])
        with self.assertRaises(ValueError):
            canberra.record(row[:-1] + ["POLYGON EMPTY"])

    def test_register_group_point(self):
        stats = Counter()
        item = {"properties": {"gid": 1, "gatunek": "Dąb - Quercus", "typ": "wieloobiektowy", "kodinspire": "group"},
                "geometry": {"type": "MultiPoint", "coordinates": [[21.1, 52.3]]}}
        result = warsaw.feature(item, stats)
        self.assertEqual(result["properties"]["atlas"]["scientificName"], "Quercus")
        self.assertEqual(stats, {"singlePointArrays": 1, "groupMembers": 1})
        item["geometry"]["coordinates"].append([21.2, 52.3])
        with self.assertRaises(ValueError):
            warsaw.feature(item, stats)

    def test_seasonwatch_identity_and_uncertainty(self):
        def row(key, **extra):
            return {"geodeticDatum": "WGS84", "countryCode": "IN", "individualCount": "1",
                    "occurrenceStatus": "present", "basisOfRecord": "HumanObservation",
                    "decimalLongitude": "77.2", "decimalLatitude": "28.6",
                    "kingdom": "Plantae", "license": phenology.LICENCE, "eventDate": "2025-01-01",
                    "organismID": "urn:ncf:epe:seasonwatch:" + key, "coordinateUncertaintyInMeters": "10",
                    "vernacularName": "Neem", "scientificName": "Azadirachta indica", **extra}
        eligible, counts = phenology.latest([
            row("1", eventDate="2026-01-01"), row("1"), row("2"),
            row("3"), row("3", decimalLongitude="77.3"),
            row("4", coordinateUncertaintyInMeters="110"), row("2e+05"),
        ])
        self.assertEqual([(k, d) for k, _, d in eligible], [("1", "2026-01-01"), ("2", "2025-01-01")])
        self.assertEqual(counts, {"observations": 7, "organisms": 5, "inconsistent": 1, "malformed": 1})
        with self.assertRaises(ValueError):
            phenology.latest([row("1", license="")])

    def test_circle_bounds_and_exclusivity(self):
        class Distance:
            def inv(self, x, y, lon, lat):
                return 0, 0, round(abs(lon - x) * 100000)

        config = {"center": [77, 28], "checkPosition": [77, 28], "count": 1}
        points = [(str(i), (lon, 28, "a", "b", "10"), "2026-01-01") for i, lon in enumerate((77.09989, 77.0999))]
        selected = seasonwatch.selection(config, points, set(), [], Distance())
        self.assertEqual([x[0] for x in selected], ["0"])
        with self.assertRaisesRegex(ValueError, "two studies"):
            seasonwatch.selection(config, points, {"0"}, [], Distance())
        with self.assertRaisesRegex(ValueError, "ward"):
            seasonwatch.selection(config, points, set(), [(77, 27, 78, 29)], Distance())

    def test_water_requires_complete_window(self):
        point = (77.2, 28.6)
        for pixels, withheld in (([80] * 25, [list(point)]), ([10] + [80] * 24, [])):
            with patch.object(water, "window", return_value=(pixels, {"srcwin": [26398, 16798, 5, 5]})):
                result = water.inspect([point, point])
                self.assertEqual(result["positions"], 1)
                self.assertEqual(result["centralWater"], 1)
                self.assertEqual(result["withhold"], withheld)
        self.assertEqual(len({t for t, _, _ in water.cells((78.0, 27.0))}), 4)
