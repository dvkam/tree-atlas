"""Small offline adapter fixtures. Run python3 -B -m unittest discover -s tests -p test_asia.py from the repository root."""

import tempfile
import unittest
from pathlib import Path

from scripts.asia import CC_BY, boundary, select, stage, tree
from scripts.asia.india import latest, hat_tree
from scripts.asia.seoul import check_terms
from scripts.asia.taiwan import TAIPEI, adapt
from scripts.asia.tama import adapt as tama_record


def observation(key, day="2026-03-05", **fields):
    # Synthetic unit fixtures never enter the downloaded snapshots.
    return {
        "organismID": "urn:ncf:epe:seasonwatch:" + key, "eventDate": day, "license": CC_BY + "legalcode",
        "kingdom": "Plantae", "geodeticDatum": "WGS84", "countryCode": "IN", "individualCount": "1",
        "basisOfRecord": "HumanObservation", "occurrenceStatus": "present", "coordinateUncertaintyInMeters": "10",
        "decimalLongitude": "77.5", "decimalLatitude": "13.1", "vernacularName": "Neem",
        "scientificName": "Azadirachta indica", **fields,
    }


class Selection(unittest.TestCase):
    def test_strict_inner_buffer_including_holes(self):
        shape = boundary([{"geometry": {"type": "Polygon", "coordinates": [
            [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]],
            [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6], [0.4, 0.4]],
        ]}}], 1)
        keep, audit = select(shape, [(0, 0), (0.0001, 0.1), (0.1, 0.1), (0.5, 0.5), (0.4, 0.5), (0.6001, 0.5)])
        self.assertEqual(list(keep), [False, False, True, False, False, False])
        self.assertEqual(audit["onBoundary"], 2)
        self.assertEqual(audit["excludedInnerStrip"], 2)

    def test_bad_polygon_is_not_silently_repaired(self):
        with self.assertRaises(ValueError):
            boundary([{"geometry": {"type": "Polygon", "coordinates": [
                [[0, 0], [1, 1], [0, 1], [1, 0], [0, 0]],
            ]}}], 1)

    def test_visits_not_points_are_deduplicated(self):
        selected, audit = latest([
            observation("1"), observation("1", "2025-01-03"), observation("2"),
            observation("3"), observation("3", decimalLongitude="77.51"),
            observation("4", coordinateUncertaintyInMeters="110"), observation("2e+05"),
        ])
        self.assertEqual([(key, day) for key, _, day in selected], [("1", "2026-03-05"), ("2", "2026-03-05")])
        self.assertEqual(audit, {"observations": 7, "organisms": 5, "inconsistent": 1, "malformed": 1})
        with self.assertRaises(ValueError):
            latest([observation("1", license="other")])
        with self.assertRaises(ValueError):
            latest([observation("1", individualCount="3")])
        with self.assertRaises(ValueError):
            latest([observation("1", coordinateUncertaintyInMeters="1")])
        with self.assertRaises(ValueError):
            latest([observation("1", decimalLatitude="NaN")])

    def test_hyderabad_placeholder_and_unidentified_records(self):
        sample = observation("1", "2024-02-10", id="event", eventID="event", occurrenceID="P1",
                             county="Hyderabad", taxonRank="Kingdom", scientificName="Plantae",
                             coordinateUncertaintyInMeters="31249.72503")
        feature = hat_tree(sample)
        self.assertIsNone(feature["geometry"])
        self.assertIsNone(feature["properties"]["atlas"]["scientificName"])
        sample["coordinateUncertaintyInMeters"] = ""
        self.assertIsNone(hat_tree(sample)["geometry"])
        for bad in ("0", "-1", "NaN", "inf"):
            with self.assertRaises(ValueError):
                hat_tree({**sample, "coordinateUncertaintyInMeters": bad})

    def test_tama_road_number_is_not_a_tag(self):
        row = {"type": "中木", "name": "不明", "route": "1", "route_type": "都道",
               "route_name": "路線", "route_nickname": "", "height": "5"}
        record = tama_record(3, row, (139.32, 35.6), "町田市")["properties"]["atlas"]
        self.assertIsNone(record["commonName"])
        self.assertIsNone(record["tag"])
        self.assertEqual(record["sourceId"], "000003")
        self.assertEqual(record["location"], "町田市 · 路線 · 都道1")
        self.assertEqual(record["height"], {"kind": "unknown"})

    def test_no_addresses_and_no_unit_repairs(self):
        row = ["1", "榕", "Ficus microcarpa", "0.73", "227", "Address", "25.1", "121.5", "學校", "Manager", ""]
        fields = adapt(TAIPEI, row)["properties"]["atlas"]
        self.assertEqual(fields["location"], "學校")
        self.assertEqual(fields["circumference"]["value"], 227)
        self.assertNotIn("Manager", str(fields))
        self.assertNotIn("Address", str(fields))
        self.assertIn("original units", fields["qualityNotes"][0])

    def test_seoul_rights_must_agree_in_both_displays(self):
        page = "2026 서울시 가로수 위치정보.xlsx 제공기관 서울특별시 제3저작권자 없음 메타정보 수정일 2026.11.23. 284,071건"
        granted = " 이용허락범위 제한 없음"
        terms = ('해당 페이지에 "서울특별시 공공데이터"를 사용한 결과임을 명시해야 합니다. '
                 '제11조 (API 및 데이터파일 이용허락 조건) 저작자 및 출처 표시 조건으로 자유이용을 허락')
        check_terms((page + granted * 2).encode(), terms.encode())
        with self.assertRaises(ValueError):
            check_terms((page + granted + "제4유형").encode(), terms.encode())

    def test_duplicates_and_swapped_axes_cannot_publish(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory)
            good = tree("one", 121.4, 25.1, "榕")
            for rows in ([good, good], [tree("two", 25.1, 121.4, "榕")], [good]):
                with self.assertRaises(ValueError):
                    stage(p, "test", rows, 2, (121, 24, 122, 26), [])
                self.assertEqual(list(p.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
