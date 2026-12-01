#!/usr/bin/env python3
"""Print the slowest test cases from `xcresulttool get test-results tests` JSON
as a markdown table, so the next speed-up starts from measured numbers.

usage: test-durations.py <tests.json> <label> [top]
"""
import json
import sys

path, label = sys.argv[1:3]
top = int(sys.argv[3]) if len(sys.argv) > 3 else 60
cases = []


def walk(node):
    if node.get("nodeType") == "Test Case":
        cases.append((float(node.get("durationInSeconds") or 0), node.get("name", "?"), node.get("result", "?")))
    for child in node.get("children", []):
        walk(child)


for root in json.load(open(path)).get("testNodes", []):
    walk(root)
cases.sort(reverse=True)
print(f"| {label} test | seconds | result |")
print("|---|---|---|")
for seconds, name, result in cases[:top]:
    print(f"| {name} | {seconds:.1f} | {result} |")
print(f"| {label} total of {len(cases)} cases | {sum(c[0] for c in cases):.1f} | |")
