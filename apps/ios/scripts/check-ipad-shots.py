#!/usr/bin/env python3
"""Fail unless each language has a 13 inch portrait shot and a landscape shot."""
import pathlib
import struct
import sys

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "build/appstore/screenshots/ipad")
needed = {
    "en-01-today.png": "portrait",
    "vi-01-today.png": "portrait",
    "en-02-today-landscape.png": "landscape",
    "vi-02-today-landscape.png": "landscape",
}
portrait = {(2064, 2752), (2048, 2732)}
landscape = {(2752, 2064), (2732, 2048)}
shots = {path.name: path for path in root.glob("*.png")}
missing = [name for name in needed if name not in shots]
extra = [name for name in shots if name not in needed]
if missing or extra:
    sys.exit(f"ipad shots missing {missing}, unexpected {extra}")
for name, kind in needed.items():
    path = shots[name]
    width, height = struct.unpack(">II", path.read_bytes()[16:24])
    ok = portrait if kind == "portrait" else landscape
    print(f"{path.name} {width}x{height}")
    if (width, height) not in ok:
        sys.exit(f"{path.name} is {width}x{height}, not a 13 inch iPad {kind} size")
