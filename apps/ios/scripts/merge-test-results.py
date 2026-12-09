#!/usr/bin/env python3
"""Merge the UI shards' xcresulttool JSON into the one ui.json and
ui-tests.json that the summary, perf record and ship report read.

usage: merge-test-results.py <parts dir> <out dir> <shard count>

A shard that left no summary counts as a failure, so a crashed shard cannot
leave a passing ui.json. startTime and finishTime span all shards (wall time).
"""
import json
import pathlib
import sys


def load(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def merge(parts, out, count):
    summaries, nodes, missing = [], [], []
    for shard in range(1, count + 1):
        summary = load(parts / f"ui-{shard}.json")
        if summary is None:
            missing.append(shard)
        else:
            summaries.append(summary)
        nodes += (load(parts / f"ui-{shard}-tests.json") or {}).get("testNodes", [])
    if not summaries:
        return None
    merged = {
        key: sum(s.get(key) or 0 for s in summaries)
        for key in ("totalTestCount", "passedTests", "failedTests", "skippedTests", "expectedFailures")
    }
    merged["testFailures"] = [f for s in summaries for f in s.get("testFailures", [])] + [
        {"testName": f"UI shard {shard}", "failureText": "no result bundle"} for shard in missing
    ]
    passed = not missing and all(s.get("result") == "Passed" for s in summaries)
    merged["result"] = "Passed" if passed else "Failed"
    starts = [s["startTime"] for s in summaries if "startTime" in s]
    finishes = [s["finishTime"] for s in summaries if "finishTime" in s]
    if starts and finishes:
        merged["startTime"], merged["finishTime"] = min(starts), max(finishes)
    out.mkdir(parents=True, exist_ok=True)
    (out / "ui.json").write_text(json.dumps(merged))
    (out / "ui-tests.json").write_text(json.dumps({"testNodes": nodes}))
    return merged


if __name__ == "__main__":
    merge(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), int(sys.argv[3]))
