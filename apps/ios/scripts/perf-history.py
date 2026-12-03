#!/usr/bin/env python3
"""Compare a perf record with the ios-metrics history, or append it there.

usage: perf-history.py compare <record.json> [--summary FILE] [--budgets FILE]
       perf-history.py append  <record.json>

History is history.jsonl on the orphan branch ios-metrics, one record per
master build. Needs GITHUB_REPOSITORY and GH_TOKEN (or GITHUB_TOKEN).

compare writes a markdown table (this run, previous master record, median of
the last 10) to FILE and prints a ::warning:: per metric that is more than 20%
worse. That comparison never fails the build. A metric over its budget in the
--budgets file (scripts/perf-budgets.json) prints an ::error:: and makes
compare exit 1. append retries when master pushes race.
"""
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time

os.environ["GIT_TERMINAL_PROMPT"] = "0"

BRANCH = "ios-metrics"
FILE = "history.jsonl"
THRESHOLD = 0.20
WINDOW = 10


def remote():
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN", "")
    repo = os.environ["GITHUB_REPOSITORY"]
    return f"https://x-access-token:{token}@github.com/{repo}.git"


def git(cwd, *args, check=True):
    # Output is captured: a failing command must not echo the token URL.
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if check and r.returncode != 0:
        sys.exit(f"git {args[0]} failed: {r.stderr.replace(remote(), '<remote>').strip()}")
    return r


def clone(dest):
    """Clone the history branch into dest. False when the branch does not exist."""
    r = subprocess.run(
        ["git", "clone", "--quiet", "--depth", "1", "--single-branch", "--branch", BRANCH, remote(), dest],
        capture_output=True, text=True,
    )
    return r.returncode == 0


def read_history(dest):
    path = os.path.join(dest, FILE)
    if not os.path.exists(path):
        return []
    out = []
    for line in open(path):
        line = line.strip()
        if line:
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    return out


def higher_is_better(name):
    return name.endswith("_passed")


def worse_by(name, value, base):
    """Fractional change in the bad direction, or None when base is 0."""
    if not base:
        return None
    change = (value - base) / abs(base)
    return -change if higher_is_better(name) else change


def fmt(value):
    if value is None:
        return ""
    if isinstance(value, float) and not value.is_integer():
        return f"{value:.4g}"
    return f"{int(value):,}" if float(value).is_integer() else str(value)


def pct(change):
    return "" if change is None else f"{change * 100:+.0f}%"


def check_budgets(record, budgets):
    """Markdown lines for the budget table and the metrics over budget.

    budgets: {metric: {"max": number, "unit": str}}. A metric this run did not
    measure (the perf tests run on master and dispatches only) is listed, not judged.
    """
    lines = [
        "",
        "#### Budgets",
        "",
        "| Metric | Unit | This run | Budget | |",
        "|---|---|---:|---:|---|",
    ]
    over = []
    for name, budget in budgets.items():
        m = record["metrics"].get(name)
        if m is None:
            lines.append(f"| {name} | {budget.get('unit', '')} | not measured | {fmt(budget['max'])} | |")
            continue
        flag = ""
        if m["value"] > budget["max"]:
            flag = "OVER"
            over.append(f"{name} is {fmt(m['value'])} {m['unit']}, over its budget of {fmt(budget['max'])}")
        lines.append(f"| {name} | {m['unit']} | {fmt(m['value'])} | {fmt(budget['max'])} | {flag} |")
    return lines, over


def compare(record_path, summary_path, budgets_path=None):
    record = json.load(open(record_path))
    with tempfile.TemporaryDirectory() as tmp:
        history = read_history(tmp) if clone(tmp) else []
    history = [h for h in history if h.get("run_id") != record.get("run_id")]
    prev = history[-1] if history else None
    recent = history[-WINDOW:]

    rows, warnings = [], []
    for name, m in record["metrics"].items():
        value = m["value"]
        base = prev["metrics"].get(name, {}).get("value") if prev else None
        series = [h["metrics"][name]["value"] for h in recent if name in h.get("metrics", {})]
        median = statistics.median(series) if series else None
        vs_prev = worse_by(name, value, base)
        vs_median = worse_by(name, value, median)
        # The median of three or more records is steadier than one previous run.
        judge = vs_median if len(series) >= 3 else vs_prev
        flag = ""
        if judge is not None and judge > THRESHOLD:
            flag = "REGRESSION"
            reference = f"median of last {len(series)}" if len(series) >= 3 else "previous master"
            warnings.append(f"{name} is {judge * 100:.0f}% worse than the {reference} ({fmt(value)} {m['unit']})")
        elif judge is None and name.endswith("_failed") and value > 0:
            flag = "FAILING"
            warnings.append(f"{name} is {fmt(value)}")
        rows.append((name, m["unit"], fmt(value), fmt(base), pct(vs_prev), fmt(median), pct(vs_median), flag))

    lines = [
        "### iOS performance (simulator numbers, Debug build)",
        "",
        f"This run {record['sha'][:8]} against the previous master record"
        + (f" {prev['sha'][:8]}" if prev else " (none yet)")
        + f" and the median of the last {len(recent)}. Positive change is worse.",
        "",
        "| Metric | Unit | This run | Previous | Change | Median | Change | |",
        "|---|---|---:|---:|---:|---:|---:|---|",
    ]
    lines += ["| " + " | ".join(r) + " |" for r in rows]
    over = []
    if budgets_path and os.path.exists(budgets_path):
        budget_lines, over = check_budgets(record, json.load(open(budgets_path)))
        lines += budget_lines
    elif budgets_path:
        print(f"perf-history: {budgets_path} not found, no budgets checked", file=sys.stderr)
    text = "\n".join(lines) + "\n"
    if summary_path:
        with open(summary_path, "a") as f:
            f.write(text)
    else:
        print(text)
    for w in warnings:
        print(f"::warning title=iOS perf::{w}")
    for o in over:
        print(f"::error title=iOS perf budget::{o}")
    if over:
        sys.exit(1)


def append(record_path):
    record = json.load(open(record_path))
    line = json.dumps(record, separators=(",", ":"))
    for attempt in range(1, 6):
        with tempfile.TemporaryDirectory() as tmp:
            dest = os.path.join(tmp, "hist")
            if not clone(dest):
                os.makedirs(dest)
                git(dest, "init", "--quiet", "--initial-branch", BRANCH)
                git(dest, "remote", "add", "origin", remote())
                with open(os.path.join(dest, "README.md"), "w") as f:
                    f.write(
                        "Perf history for the AI;DR iPhone app, one JSON record per master build in\n"
                        "history.jsonl, appended by .github/workflows/ios.yml. See apps/ios/perf/README.md on master.\n"
                    )
            if any(h.get("run_id") == record.get("run_id") and h.get("sha") == record.get("sha") for h in read_history(dest)):
                print("record already in history")
                return
            with open(os.path.join(dest, FILE), "a") as f:
                f.write(line + "\n")
            git(dest, "config", "user.name", "github-actions[bot]")
            git(dest, "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com")
            git(dest, "add", ".")
            git(dest, "commit", "--quiet", "-m", f"perf: run {record.get('run_number')} {record.get('sha', '')[:8]}")
            if git(dest, "push", "--quiet", "origin", f"HEAD:refs/heads/{BRANCH}", check=False).returncode == 0:
                print(f"appended run {record.get('run_id')} to {BRANCH}/{FILE} (attempt {attempt})")
                return
        print(f"push raced, retrying ({attempt}/5)", file=sys.stderr)
        time.sleep(2 * attempt)
    sys.exit("could not append to the history after 5 attempts")


def main():
    args = sys.argv[1:]
    if len(args) >= 2 and args[0] == "compare":
        summary = args[args.index("--summary") + 1] if "--summary" in args else None
        budgets = args[args.index("--budgets") + 1] if "--budgets" in args else None
        compare(args[1], summary, budgets)
    elif len(args) == 2 and args[0] == "append":
        append(args[1])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
