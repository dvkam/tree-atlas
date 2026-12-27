"""Fetch the ten reviewed inventories. Python 3.12 and Shapely 2.2.0."""

import json
import os
from pathlib import Path

from asia import india, seoul, taiwan, tama


def acquire(root):
    root.mkdir(exist_ok=True, parents=True)
    sources = [
        seoul.acquire(root),
        *taiwan.acquire(root),
        *tama.acquire(root),
        india.hyderabad(root),
        *india.seasonwatch(root),
    ]
    if len({s["id"] for s in sources}) != 10:
        raise ValueError("Incomplete Asia acquisition")
    temporary = root / f"asia-{os.getpid()}.tmp"
    temporary.write_text(json.dumps({"sources": sources}, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(root / "asia-provenance.json")


if __name__ == "__main__":
    acquire(Path(__file__).resolve().parents[1] / "data/raw")
