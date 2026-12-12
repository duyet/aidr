#!/usr/bin/env python3
"""Tests for check-live-feed.py: python3 -m unittest discover -s scripts -p '*_test.py'"""
import importlib.util
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_live_feed", os.path.join(HERE, "check-live-feed.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def bullet(i, text="A story", pic=True):
    return {"text": text, "image_url": f"https://p/{i}.jpg" if pic else None, "image_item_id": f"id{i}"}


def feed(date="2026-12-09", n=6, **over):
    rows = [bullet(i) for i in range(n)]
    for i, b in over.items():
        rows[int(i[1:])] = b
    return {"tldr": {"date": date, "bullets_en": rows, "bullets_vi": list(rows)}}


class CheckLiveFeed(unittest.TestCase):
    def test_good_edition_passes(self):
        self.assertEqual(mod.problems(feed(), "2026-12-09", lambda *_: True), [])

    def test_yesterdays_edition_fails(self):
        self.assertTrue(mod.problems(feed("2026-12-08"), "2026-12-09", lambda *_: True))

    def test_edition_day_follows_vietnam_after_17_utc(self):
        utc = mod.datetime.timezone.utc
        self.assertEqual(mod.edition_day(mod.datetime.datetime(2026, 12, 12, 18, 28, tzinfo=utc)), "2026-12-13")
        self.assertEqual(mod.edition_day(mod.datetime.datetime(2026, 12, 12, 16, 59, tzinfo=utc)), "2026-12-12")

    def test_row_without_picture_fails_instead_of_falling_back(self):
        out = mod.problems(feed(r2=bullet(2, pic=False)), "2026-12-09", lambda *_: True)
        self.assertTrue(any("no real picture" in e for e in out))

    def test_thumb_that_does_not_load_fails(self):
        out = mod.problems(feed(), "2026-12-09", lambda i, _u: i != "id1")
        self.assertTrue(any("did not return an image" in e for e in out))

    def test_pricing_word_fails_in_either_language(self):
        out = mod.problems(feed(r0=bullet(0, "Tool is free")), "2026-12-09", lambda *_: True)
        self.assertTrue(any("pricing word" in e for e in out))
        out = mod.problems(feed(r0=bullet(0, "Công cụ miễn phí")), "2026-12-09", lambda *_: True)
        self.assertTrue(any("pricing word" in e for e in out))

    def test_too_few_rows_fails(self):
        self.assertTrue(mod.problems(feed(n=3), "2026-12-09", lambda *_: True))


if __name__ == "__main__":
    unittest.main()
