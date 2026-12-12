#!/usr/bin/env python3
"""One more run for a cold launch the simulator could not start.

usage: perf-retry.py should-retry <perf summary.json>
       perf-retry.py only-cold-launch <perf summary.json>
       perf-retry.py merge <part dir>

XCTest never fails testColdLaunch for being slow (the gate for that is the
budget in perf-budgets.json). It fails it when the simulator cannot launch the
app ("Timed out while launching application via Xcode") or loses a launch's
metric ("Received unexpected number of metrics: 0"). should-retry exits 0 only
for such a failure, so a crash at launch still fails at once. only-cold-launch
exits 0 when testColdLaunch is the one failed test. merge puts the retry's
results (perf-coldlaunch*.json) in place of the first attempt's in perf.json,
perf-tests.json and perf-raw.json, so the record's launch time comes from the
retry alone and a launch that failed twice still counts as failed.
"""
import json
import pathlib
import re
import sys

TEST = "PerformanceTests/testColdLaunch()"
INFRA = re.compile(r"Timed out while launching application|Failed to launch .* via Xcode|unexpected number of metrics: 0")


def load(path):
    try:
        return json.loads(pathlib.Path(path).read_text())
    except (OSError, ValueError):
        return None


def failures(summary):
    return (summary or {}).get("testFailures", [])


def is_cold_launch(failure):
    return failure.get("testIdentifierString") == TEST


def should_retry(summary):
    launch = [f for f in failures(summary) if is_cold_launch(f)]
    return bool(launch) and all(INFRA.search(f.get("failureText", "")) for f in launch)


def only_cold_launch(summary):
    found = failures(summary)
    return bool(found) and all(is_cold_launch(f) for f in found) and summary.get("failedTests") == 1


def replace_node(node, fresh):
    """Swaps the testColdLaunch case in an xcresulttool tests tree."""
    if isinstance(node, dict):
        return {k: fresh if isinstance(v, dict) and v.get("nodeIdentifier") == TEST else replace_node(v, fresh) for k, v in node.items()}
    if isinstance(node, list):
        return [fresh if isinstance(v, dict) and v.get("nodeIdentifier") == TEST else replace_node(v, fresh) for v in node]
    return node


def find_node(node):
    if isinstance(node, dict):
        if node.get("nodeIdentifier") == TEST:
            return node
        node = list(node.values())
    if isinstance(node, list):
        for v in node:
            hit = find_node(v)
            if hit:
                return hit
    return None


def merge(parts):
    retry = load(parts / "perf-coldlaunch.json")
    first = load(parts / "perf.json")
    if retry is None or first is None:
        return
    merged = dict(first)
    merged["testFailures"] = [f for f in failures(first) if not is_cold_launch(f)] + failures(retry)
    merged["failedTests"] = first.get("failedTests", 0) - 1 + retry.get("failedTests", 0)
    merged["passedTests"] = first.get("passedTests", 0) + retry.get("passedTests", 0)
    merged["result"] = "Passed" if merged["failedTests"] == 0 else "Failed"
    if "finishTime" in retry:
        merged["finishTime"] = max(first.get("finishTime", 0), retry["finishTime"])
    (parts / "perf.json").write_text(json.dumps(merged))

    tests, node = load(parts / "perf-tests.json"), find_node(load(parts / "perf-coldlaunch-tests.json"))
    if tests is not None and node is not None:
        (parts / "perf-tests.json").write_text(json.dumps(replace_node(tests, node)))

    raw = [t for t in load(parts / "perf-raw.json") or [] if t.get("testIdentifier") != TEST]
    raw += [t for t in load(parts / "perf-coldlaunch-raw.json") or [] if t.get("testIdentifier") == TEST]
    (parts / "perf-raw.json").write_text(json.dumps(raw))
    print(f"perf-retry: testColdLaunch retried, {'passed' if retry.get('failedTests', 0) == 0 else 'failed again'}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    command, arg = sys.argv[1], sys.argv[2]
    if command == "should-retry":
        sys.exit(0 if should_retry(load(arg)) else 1)
    if command == "only-cold-launch":
        sys.exit(0 if only_cold_launch(load(arg)) else 1)
    if command == "merge":
        merge(pathlib.Path(arg))
        sys.exit(0)
    sys.exit(__doc__)
