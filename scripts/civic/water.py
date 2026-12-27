"""Recheck study points against the full-resolution first band of ESA WorldCover 2021 v200.

Each hash covers the selected, uncompressed class bytes in north-to-south row order.
The source is credited in NOTICE. Tile contents are never distributed.
"""

import hashlib
import json
import math
import subprocess
from collections import defaultdict
from pathlib import Path
from tempfile import NamedTemporaryFile

from . import require

BASE = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_"
SCALE = 12000
EDGE = SCALE * 3


def window(tile, limits):
    code = f"N{3 * tile[1]:02d}E{3 * tile[0]:03d}"
    url = BASE + code + "_Map.tif"
    col, row, last_col, last_row = limits
    width, height = last_col - col + 1, last_row - row + 1
    require(0 < width < 3600 and 0 < height < 3600, "Review selected WorldCover window")
    with NamedTemporaryFile(suffix=".pgm") as output:
        subprocess.run(["gdal_translate", "-q", "--config", "GDAL_PAM_ENABLED", "NO",
                        "--config", "GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR",
                        "--config", "GDAL_HTTP_MAX_RETRY", "3", "--config", "GDAL_HTTP_RETRY_DELAY", "2",
                        "-b", "1", "-srcwin", str(col), str(row), str(width), str(height),
                        "-of", "PNM", "/vsicurl/" + url, output.name], check=True, timeout=300)
        header, dimensions, depth, pixels = Path(output.name).read_bytes().split(b"\n", 3)
    require(header == b"P5" and dimensions == f"{width} {height}".encode() and depth == b"255"
            and len(pixels) == width * height and pixels.count(0) < len(pixels), "Review land-cover data")
    return pixels, {
        "tile": code, "srcwin": [col, row, width, height],
        "sha256": hashlib.sha256(pixels).hexdigest(),
    }


def cells(point):
    x, y = point
    col, row = math.floor(x * SCALE), math.floor(-y * SCALE)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            xx, cc = divmod(col + dx, EDGE)
            yy, rr = divmod(row + dy, EDGE)
            yield (xx, -1-yy), cc, rr


def point_hash(points):
    return hashlib.sha256(json.dumps(sorted(set(points)), separators=(",", ":")).encode()).hexdigest()


def inspect(points):
    unique = sorted(set(points))
    limits = {}
    for point in unique:
        for tile, x, y in cells(point):
            w, n, e, s = limits.get(tile, (x, y, x, y))
            limits[tile] = min(w, x), min(n, y), max(e, x), max(s, y)
    raster = {k: window(k, bounds) for k, bounds in sorted(limits.items())}

    def value(tile, x, y):
        body, evidence = raster[tile]
        left, top, width, _ = evidence["srcwin"]
        return body[(y-top) * width + (x-left)]

    hits, withheld = 0, []
    for point in unique:
        types = [value(*cell) for cell in cells(point)]
        require(types[12] != 0, f"Missing WorldCover point data at {point}")
        hits += types[12] == 80
        if all(v == 80 for v in types):
            withheld.append(list(point))
    return {
        "pointsSha256": point_hash(unique), "positions": len(unique), "centralWater": hits,
        "withhold": withheld, "windows": [evidence for _, evidence in raster.values()],
    }
