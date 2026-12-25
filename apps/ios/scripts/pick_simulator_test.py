#!/usr/bin/env python3
"""Tests for pick-simulator.py: python3 -m unittest discover -s scripts -p '*_test.py'"""
import json
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "pick-simulator.py")


def device(name, udid, available=True):
    return {"name": name, "udid": udid, "isAvailable": available}


def pick(devices, *args):
    return subprocess.run(
        [sys.executable, SCRIPT, *args],
        input=json.dumps({"devices": devices}),
        capture_output=True,
        text=True,
    )


RUNTIME = "com.apple.CoreSimulator.SimRuntime.iOS-"


class PickSimulatorTest(unittest.TestCase):
    def test_newest_runtime_wins_over_a_better_model(self):
        # The screenshots must come from the newest iOS the runner has.
        out = pick(
            {
                RUNTIME + "18-6": [device("iPhone 16 Pro", "OLD")],
                RUNTIME + "26-0": [device("iPhone 17", "NEW")],
            }
        )
        self.assertEqual(out.stdout.strip(), "NEW")

    def test_runtime_compares_numbers_not_text(self):
        out = pick(
            {
                RUNTIME + "9-3": [device("iPhone 6", "NINE")],
                RUNTIME + "18-1": [device("iPhone 6", "EIGHTEEN")],
            }
        )
        self.assertEqual(out.stdout.strip(), "EIGHTEEN")

    def test_pro_is_preferred_on_the_same_runtime(self):
        out = pick(
            {
                RUNTIME + "26-0": [
                    device("iPhone 17", "BASE"),
                    device("iPhone 17 Pro Max", "MAX"),
                    device("iPhone 17 Pro", "PRO"),
                ]
            }
        )
        self.assertEqual(out.stdout.strip(), "PRO")

    def test_unavailable_and_non_iphone_devices_are_skipped(self):
        out = pick(
            {
                RUNTIME + "26-0": [
                    device("iPhone 17 Pro", "GONE", available=False),
                    device("iPad Pro", "IPAD"),
                    device("iPhone 17", "OK"),
                ]
            }
        )
        self.assertEqual(out.stdout.strip(), "OK")

    def test_a_name_picks_only_that_model(self):
        out = pick(
            {
                RUNTIME + "26-0": [
                    device("iPhone 17 Pro", "PRO"),
                    device("iPhone 17 Pro Max", "MAX"),
                ]
            },
            "iPhone 17 Pro Max",
        )
        self.assertEqual(out.stdout.strip(), "MAX")

    def test_ipad_prefix_picks_the_newer_13_inch(self):
        out = pick(
            {
                RUNTIME + "26-0": [
                    device("iPad Pro 11-inch (M4)", "ELEVEN"),
                    device("iPad Pro 13-inch (M4)", "OLD"),
                    device("iPad Pro 13-inch (M5)", "NEW"),
                    device("iPhone 17 Pro", "PHONE"),
                ]
            },
            "iPad Pro 13-inch",
        )
        self.assertEqual(out.stdout.strip(), "NEW")

    def test_no_match_fails_and_lists_what_exists(self):
        out = pick({RUNTIME + "26-0": [device("iPhone 17", "A")]}, "iPhone 99")
        self.assertNotEqual(out.returncode, 0)
        self.assertIn("iPhone 17", out.stderr)


if __name__ == "__main__":
    unittest.main()
