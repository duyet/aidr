#!/usr/bin/env python3
"""Print the UDID of the newest available iPhone simulator.

usage: pick-simulator.py [name]

Reads `xcrun simctl list devices available -j` on stdin. Picks the highest iOS
runtime, then prefers a Pro iPhone (the 6.3 inch size the screenshots target).
With a name ("iPhone 17 Pro Max"), picks only that model, on its newest runtime.
"""
import json
import re
import sys


def runtime_version(key):
    m = re.search(r"iOS-(\d+)-(\d+)(?:-(\d+))?$", key)
    return tuple(int(x or 0) for x in m.groups()) if m else None


def rank(name):
    if re.fullmatch(r"iPhone \d+ Pro", name):
        return 0
    if re.fullmatch(r"iPhone \d+", name):
        return 1
    return 2


def main():
    devices = json.load(sys.stdin)["devices"]
    wanted = sys.argv[1] if len(sys.argv) > 1 else None
    best = None
    for key, items in devices.items():
        version = runtime_version(key)
        if version is None:
            continue
        for d in items:
            if not d["name"].startswith("iPhone") or not d.get("isAvailable", True):
                continue
            if wanted and d["name"] != wanted:
                continue
            gen = [int(x) for x in re.findall(r"\d+", d["name"])[:1]] or [0]
            score = (version, -rank(d["name"]), gen[0])
            if best is None or score > best[0]:
                best = (score, d)
    if best is None:
        names = sorted({d["name"] for items in devices.values() for d in items if d["name"].startswith("iPhone")})
        sys.exit(f"no {wanted or 'iPhone'} simulator available; have: {', '.join(names)}")
    d = best[1]
    print(f"{d['udid']}\t{d['name']}\tiOS {'.'.join(map(str, best[0][0]))}", file=sys.stderr)
    print(d["udid"])


main()
