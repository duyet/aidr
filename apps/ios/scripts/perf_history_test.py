#!/usr/bin/env python3
"""Tests for perf-history.py budgets: python3 -m unittest discover -s scripts -p '*_test.py'"""
import importlib.util
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("perf_history", os.path.join(HERE, "perf-history.py"))
perf_history = importlib.util.module_from_spec(spec)
spec.loader.exec_module(perf_history)


def dump(value, path):
    with open(path, "w") as f:
        json.dump(value, f)


def read(path):
    with open(path) as f:
        return f.read()


def record(**metrics):
    return {
        "sha": "0" * 40,
        "run_id": "1",
        "metrics": {name: {"value": value, "unit": "u", "n": 1} for name, value in metrics.items()},
    }


class Budgets(unittest.TestCase):
    def test_a_metric_over_its_budget_is_reported(self):
        lines, over = perf_history.check_budgets(record(**{"build.ipa_bytes": 2_500_000}), {"build.ipa_bytes": {"max": 2_300_000}})
        self.assertEqual(len(over), 1)
        self.assertIn("build.ipa_bytes", over[0])
        self.assertTrue(any("OVER" in line for line in lines))

    def test_a_metric_at_or_under_its_budget_passes(self):
        _, over = perf_history.check_budgets(record(**{"build.ipa_bytes": 2_300_000}), {"build.ipa_bytes": {"max": 2_300_000}})
        self.assertEqual(over, [])

    def test_a_metric_this_run_did_not_measure_is_listed_not_judged(self):
        lines, over = perf_history.check_budgets(record(), {"perf.journey.memory_physical_peak": {"max": 1, "unit": "kB"}})
        self.assertEqual(over, [])
        self.assertTrue(any("not measured" in line for line in lines))

    def test_compare_exits_1_on_a_budget_breach_and_still_writes_the_table(self):
        # No GITHUB_REPOSITORY: the history clone is skipped, as on a fork.
        os.environ.pop("GITHUB_REPOSITORY", None)
        perf_history.clone = lambda dest: False
        with tempfile.TemporaryDirectory() as tmp:
            rec = os.path.join(tmp, "record.json")
            budgets = os.path.join(tmp, "budgets.json")
            summary = os.path.join(tmp, "summary.md")
            dump(record(**{"perf.feeddecode.clock_time_monotonic": 2.0}), rec)
            dump({"perf.feeddecode.clock_time_monotonic": {"max": 1.0, "unit": "s"}}, budgets)
            out = io.StringIO()
            with redirect_stdout(out), self.assertRaises(SystemExit) as exit:
                perf_history.compare(rec, summary, budgets)
            self.assertEqual(exit.exception.code, 1)
            self.assertIn("::error title=iOS perf budget::", out.getvalue())
            self.assertIn("perf.feeddecode.clock_time_monotonic", read(summary))

    def test_the_checked_in_budgets_name_metrics_the_record_produces(self):
        budgets = json.loads(read(os.path.join(HERE, "perf-budgets.json")))
        self.assertTrue(budgets)
        for name, budget in budgets.items():
            self.assertRegex(name, r"^(build|perf)\.")
            self.assertGreater(budget["max"], 0)


if __name__ == "__main__":
    unittest.main()
