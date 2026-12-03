#!/usr/bin/env python3
"""Name the tests that failed and then passed on the retry
(-retry-tests-on-failure), from `xcresulttool get test-results tests` JSON.
A pass on the second try keeps the run green, so this is where a flaky test
shows: a warning on the run page and a table in the step summary.

usage: test-retries.py <tests.json> <label>
"""
import json
import os
import sys

path, label = sys.argv[1:3]
flaky = []


def repetitions(node, result):
    """Repetitions under one test case that ended with this result."""
    count = 0
    for child in node.get("children", []):
        if child.get("nodeType") == "Repetition" and child.get("result") == result:
            count += 1
        count += repetitions(child, result)
    return count


def walk(node, suite):
    if node.get("nodeType") == "Test Suite":
        suite = node.get("name", suite)
    if node.get("nodeType") == "Test Case":
        # Whatever result Xcode rolls up for the case: a fail and a pass is a flake.
        failed = repetitions(node, "Failed")
        if failed and repetitions(node, "Passed"):
            flaky.append((f"{suite}/{node.get('name', '?')}", failed))
        return
    for child in node.get("children", []):
        walk(child, suite)


for root in json.load(open(path)).get("testNodes", []):
    walk(root, "?")

for name, failed in flaky:
    print(f"::warning title={label} test passed on retry::{name} failed {failed} time(s), then passed")
summary = os.environ.get("GITHUB_STEP_SUMMARY")
if flaky and summary:
    with open(summary, "a") as out:
        out.write(f"\n| {label} passed on retry | failed tries |\n|---|---|\n")
        for name, failed in flaky:
            out.write(f"| {name} | {failed} |\n")
