#!/usr/bin/env python3
"""Fold one CI run into a single perf record.

usage: perf-metrics.py --out record.json [--perf perf-raw.json ...] [--unit unit.json]
         [--ui ui.json] [--perf-summary perf.json] [--ipa AIDR-unsigned.ipa]
         [--app AIDR.app/AIDR] [--udid UDID] [--xcode TEXT] [--simulator TEXT]

--perf is `xcresulttool get test-results metrics` output, once per result bundle
(the perf tests, and the unit tests for the feed decode benchmark). --unit, --ui and
--perf-summary are `get test-results summary` output. Run, commit and tool
facts come from the GitHub Actions environment; --xcode and --simulator name the
test runner's when the record is built on another machine. Metrics that report no
measurements (a signpost metric the simulator cannot emit) are dropped.

Record: {sha, run_id, run_number, ref, date, xcode, simulator,
         metrics: {name: {value, unit, n}}}
"""
import argparse
import json
import os
import re
import statistics
import subprocess
import sys
from datetime import datetime, timezone


def slug(text):
    return re.sub(r"[^A-Za-z0-9]+", "_", text).strip("_").lower()


def walk(node, test=None):
    """Yield (test identifier, metric dict) for every metric with measurements."""
    if isinstance(node, dict):
        test = node.get("testIdentifier") or node.get("testIdentifierString") or test
        if isinstance(node.get("measurements"), list) and ("identifier" in node or "displayName" in node):
            yield test, node
        for value in node.values():
            yield from walk(value, test)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value, test)


def perf_metrics(path):
    out = {}
    try:
        raw = json.load(open(path))
    except (OSError, ValueError) as err:
        print(f"perf-metrics: no perf metrics read from {path}: {err}", file=sys.stderr)
        return out
    for test, metric in walk(raw):
        values = [float(v) for v in metric["measurements"] if isinstance(v, (int, float))]
        if not values:
            continue
        test_name = re.sub(r"^.*/", "", test or "unknown")
        test_name = re.sub(r"\(\)$", "", test_name)
        test_name = re.sub(r"^test", "", test_name)
        ident = metric.get("identifier") or metric.get("displayName", "metric")
        ident = re.sub(r"^com\.apple\.dt\.", "", ident)
        ident = re.sub(r"^xctmetric_", "", slug(ident))
        ident = re.sub(r"(cpu|memory)_oneni_aidr_app_", r"\1_", ident)
        name = f"perf.{slug(test_name)}.{ident}"
        unit = metric.get("unitOfMeasurement") or metric.get("unit") or ""
        # The simulator has no counters for CPU cycles and instructions: all zeros.
        if unit in ("kC", "kI") and not any(values):
            continue
        out[name] = {"value": round(statistics.median(values), 4), "unit": unit, "n": len(values)}
    return out


def summary_facts(prefix, path):
    try:
        s = json.load(open(path))
    except (OSError, ValueError):
        return {}
    out = {
        f"tests.{prefix}_passed": {"value": s.get("passedTests", 0), "unit": "count", "n": 1},
        f"tests.{prefix}_failed": {"value": s.get("failedTests", 0), "unit": "count", "n": 1},
    }
    start, finish = s.get("startTime"), s.get("finishTime")
    if isinstance(start, (int, float)) and isinstance(finish, (int, float)) and finish >= start:
        out[f"tests.{prefix}_seconds"] = {"value": round(finish - start, 1), "unit": "s", "n": 1}
    return out


def size_fact(name, path):
    if path and os.path.exists(path):
        return {name: {"value": os.path.getsize(path), "unit": "bytes", "n": 1}}
    print(f"perf-metrics: {path} not found, no {name}", file=sys.stderr)
    return {}


def tool_version():
    try:
        return " ".join(subprocess.check_output(["xcodebuild", "-version"], text=True).split())
    except (OSError, subprocess.CalledProcessError):
        return ""


def simulator(udid):
    try:
        devices = json.loads(subprocess.check_output(["xcrun", "simctl", "list", "devices", "-j"], text=True))["devices"]
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError):
        return ""
    for runtime, items in devices.items():
        for d in items:
            if d.get("udid") == udid:
                return f"{d['name']}, {runtime.rsplit('.', 1)[-1]}"
    return ""


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--perf", action="append", default=[])
    for flag in ("unit", "ui", "perf-summary", "ipa", "app", "udid", "xcode", "simulator"):
        p.add_argument(f"--{flag}")
    a = p.parse_args()

    metrics = {}
    metrics.update(size_fact("build.ipa_bytes", a.ipa))
    metrics.update(size_fact("build.app_binary_bytes", a.app))
    for prefix, path in (("unit", a.unit), ("ui", a.ui), ("perf", a.perf_summary)):
        if path:
            metrics.update(summary_facts(prefix, path))
    for path in a.perf:
        metrics.update(perf_metrics(path))

    env = os.environ.get
    record = {
        "sha": env("GITHUB_SHA", ""),
        "run_id": env("GITHUB_RUN_ID", ""),
        "run_number": env("GITHUB_RUN_NUMBER", ""),
        "ref": env("GITHUB_REF_NAME", ""),
        "date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "xcode": a.xcode or tool_version(),
        "simulator": a.simulator or (simulator(a.udid) if a.udid else ""),
        "metrics": dict(sorted(metrics.items())),
    }
    with open(a.out, "w") as f:
        json.dump(record, f, indent=2)
        f.write("\n")
    perf_count = sum(1 for k in metrics if k.startswith("perf."))
    print(f"perf-metrics: {len(metrics)} metrics ({perf_count} from XCTest) -> {a.out}")


main()
