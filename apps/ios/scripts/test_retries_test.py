#!/usr/bin/env python3
"""Tests for test-retries.py: python3 -m unittest discover -s scripts -p '*_test.py'"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "test-retries.py")


def rep(result):
    return {"nodeType": "Repetition", "result": result}


def case(name, *results):
    return {
        "nodeType": "Test Case",
        "name": name,
        "result": "Passed",
        "children": [rep(r) for r in results],
    }


def suite(name, *cases):
    return {"nodeType": "Test Suite", "name": name, "children": list(cases)}


def run(nodes):
    with tempfile.TemporaryDirectory() as tmp:
        tests = os.path.join(tmp, "tests.json")
        summary = os.path.join(tmp, "summary.md")
        with open(tests, "w") as f:
            json.dump({"testNodes": nodes}, f)
        env = {**os.environ, "GITHUB_STEP_SUMMARY": summary}
        out = subprocess.run(
            [sys.executable, SCRIPT, tests, "unit"],
            capture_output=True,
            text=True,
            env=env,
        )
        table = ""
        if os.path.exists(summary):
            with open(summary) as f:
                table = f.read()
        return out, table


class TestRetriesTest(unittest.TestCase):
    def test_a_fail_then_pass_is_named_as_flaky(self):
        # A pass on the retry keeps the run green; this is the only place the flake shows.
        out, table = run([suite("TodayTests", case("testRefresh", "Failed", "Passed"))])
        self.assertEqual(out.returncode, 0)
        self.assertIn("::warning title=unit test passed on retry::TodayTests/testRefresh", out.stdout)
        self.assertIn("failed 1 time(s)", out.stdout)
        self.assertIn("| TodayTests/testRefresh | 1 |", table)

    def test_a_clean_pass_and_a_hard_fail_are_not_flaky(self):
        out, table = run(
            [
                suite(
                    "S",
                    case("testClean", "Passed"),
                    case("testBroken", "Failed", "Failed"),
                )
            ]
        )
        self.assertEqual(out.stdout, "")
        self.assertEqual(table, "")

    def test_repetitions_nested_under_a_case_are_counted(self):
        nested = {
            "nodeType": "Test Case",
            "name": "testDeep",
            "children": [
                {"nodeType": "Device", "children": [rep("Failed"), rep("Failed"), rep("Passed")]}
            ],
        }
        out, _ = run([suite("S", nested)])
        self.assertIn("S/testDeep failed 2 time(s)", out.stdout)


if __name__ == "__main__":
    unittest.main()
