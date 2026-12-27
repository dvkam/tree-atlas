"""Seoul's 2026 management workbook. The hash locks the OOXML layout and sheet order."""

import io
import json
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter

from shapely import contains_xy

from . import CC_BY, boundary, check_page, fetch, stage, tree

CATALOGUE = "https://data.seoul.go.kr/dataList/OA-23040/S/1/datasetView.do"
TERMS = "https://data.seoul.go.kr/etc/accessTerms.do"
DOWNLOAD = "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false"
WORKBOOK = "a24e0f9d26d1d8a8b2f2cc0eb617f8266bc074b4842ae6c9618f2786636ee31c"
BOUNDARY = (
    "https://raw.githubusercontent.com/vuski/admdongkor/3bc00489b76696db864bdbea4b19985cdfa8b403/"
    "ver20261001/HangJeongDong_ver20261001.geojson"
)
CREDIT = (
    "This data is derived from administrative-dong boundaries released by Statistics Korea SGIS "
    "(https://sgis.kostat.go.kr) under KOGL Type 1, modified by vuski/admdongkor "
    "(https://github.com/vuski/admdongkor), distributed under CC BY 4.0."
)
HEADERS = ["자치구", "노선", "수종", "도로명 주소", "지번 주소", "좌표(경도)", "좌표(위도)"]
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
OTHER = {
    "공분": "The workbook records a vacant planting site (공분).",
    "(수동)폭염그늘막": "The workbook records a shade structure ((수동)폭염그늘막).",
    "기타": "The workbook gives 기타 (other) in the species column.",
}


def check_terms(page, terms):
    text = check_page(page, "2026 서울시 가로수 위치정보.xlsx", "제공기관 서울특별시",
                      "제3저작권자 없음", "메타정보 수정일 2026.11.23.", "284,071건")
    if text.count("이용허락범위제한없음") != 2 or "제4유형" in text:
        raise ValueError("Review Seoul file permissions")
    check_page(terms, '해당 페이지에 "서울특별시 공공데이터"를 사용한 결과임을 명시해야 합니다.',
               "제11조 (API 및 데이터파일 이용허락 조건)", "저작자 및 출처 표시 조건으로 자유이용을 허락")


def rows(data):
    with zipfile.ZipFile(io.BytesIO(data)) as book:
        sheets = ET.fromstring(book.read("xl/workbook.xml")).find(NS + "sheets")
        if len(sheets) != 27:
            raise ValueError("Expected 25 district sheets and two additional managers")
        with book.open("xl/sharedStrings.xml") as source:
            strings = [el.findtext(NS + "t") for _, el in ET.iterparse(source) if el.tag == NS + "si"]
        for index, sheet in enumerate(sheets, 1):
            name = sheet.attrib["name"]
            with book.open(f"xl/worksheets/sheet{index}.xml") as source:
                number = 0
                for _, row in ET.iterparse(source):
                    if row.tag != NS + "row":
                        continue
                    number += 1
                    cells = row.findall(NS + "c")
                    expected = "A" if number <= 2 else "ABCDEFG"
                    if ([c.attrib["r"] for c in cells] != [f"{k}{number}" for k in expected]
                            or any(c.get("t") != "s" for c in cells)):
                        raise ValueError("Unexpected Seoul columns or missing row")
                    values = [strings[int(c.findtext(NS + "v"))] for c in cells]
                    row.clear()
                    if number <= 3:
                        if values != [["가로수 위치 정보"], ["관리청: " + name], HEADERS][number - 1]:
                            raise ValueError("Unexpected Seoul heading")
                        continue
                    manager, route, plant, _, _, lon, lat = values
                    if manager != name or not plant.strip():
                        raise ValueError("Seoul sheet or species mismatch")
                    # Never carry street numbers or parcel addresses into the release.
                    yield f"{index:02d}-{number:05d}", manager, route.strip(), plant, lon, lat


def adapt(row, polygon):
    key, manager, route, label, lon, lat = row
    notes = []
    fields = {}
    if label in OTHER:
        notes.append(OTHER[label])
        if label != "기타":
            fields["sourceStatus"] = label
    if not lat:
        if key != "14-00268":
            raise ValueError("Unexpected incomplete point")
        x = y = None
        notes.append("Latitude is missing. No position was inferred from the address.")
    else:
        x, y = float(lon), float(lat)
        if not contains_xy(polygon, x, y):
            notes.append("This city-managed record lies on or outside the mapped Seoul boundary.")
    return tree(key, x, y, None if label in OTHER else label,
                location=" · ".join(filter(None, (manager, route))), notes=notes, **fields)


def checked_features(data, polygon):
    labels = Counter()
    missing = outside = 0
    for row in rows(data):
        labels[row[3]] += 1
        feature = adapt(row, polygon)
        if not feature["geometry"]:
            missing += 1
        elif not contains_xy(polygon, *feature["geometry"]["coordinates"]):
            outside += 1
        yield feature
    if (missing, outside, len(labels), [labels[k] for k in OTHER]) != (1, 828, 73, [5881, 1, 1367]):
        raise ValueError("Unexpected Seoul file composition")


def acquire(root):
    requests = []
    check_terms(fetch(requests, CATALOGUE), fetch(requests, TERMS))
    geo = json.loads(fetch(requests, BOUNDARY, "843ece3a0b3429742cd4a1b699cc13987a88b5e5401f382e7fdaaa194ea5e605"))
    city = boundary([f for f in geo["features"] if f["properties"]["sido"] == "11"], 427)
    data = fetch(requests, DOWNLOAD, WORKBOOK, form="infId=OA-23040&seqNo=&seq=1&infSeq=4")
    return stage(
        root, "seoul", checked_features(data, city), 287636, (126.76, 37.42, 127.20, 37.71), requests,
        scope="full", url=CATALOGUE, licence="Seoul Open Data Plaza · attribution", licenceUrl=TERMS,
        attribution="서울특별시 공공데이터 · 서울특별시 정원도시국 조경과, 서울시 가로수 위치 정보 (2026). Adapted by Tree Atlas.",
        coverage=(
            "Seoul’s 2026 street-tree workbook includes 5,881 vacant sites, one shade structure "
            "and 1,367 records labelled other. The 27 sheets contain 287,636 rows. The catalogue "
            "lists 284,071 for text/CSV. Positions and plant labels are approximate."
        ),
        identity="One-based workbook sheet and Excel row, including the three heading rows. Release only.",
        upstreamCount=287636, sourceUpdatedAt="2026-09-30",
        transformations="Keep the managing unit and road. Omit street numbers and parcels. No inferred dates or condition.",
        coordinateReferenceSystem="Published longitude and latitude in degrees. Datum unspecified. No conversion.",
        comparison={
            "purpose": "Flag 828 points outside the 427-area union without clipping the city workbook.",
            "attribution": CREDIT, "licenceUrl": CC_BY, "source": BOUNDARY,
        },
    )
