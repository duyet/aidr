#!/usr/bin/env python3
"""Fail unless the iPad folder has one English and one Vietnamese 13 inch shot."""
import pathlib
import struct
import sys

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "build/appstore/screenshots/ipad")
shots = sorted(root.glob("*.png"))
ok = {(2064, 2752), (2048, 2732)}
langs = {path.name[:2] for path in shots}
if langs != {"en", "vi"}:
    sys.exit(f"ipad shots need en and vi, have {[path.name for path in shots]}")
for path in shots:
    width, height = struct.unpack(">II", path.read_bytes()[16:24])
    print(f"{path.name} {width}x{height}")
    if (width, height) not in ok:
        sys.exit(f"{path.name} is {width}x{height}, not a 13 inch iPad size")
