#!/usr/bin/env python3
"""Preflight for the App Store screenshots, which are shot against the live site.

usage: check-live-feed.py [--base https://aidr.today] [--top 6] [--save out.json]

Fetches /api/feed and fails (exit 1) unless today's edition is out and the
first --top digest rows of English and Vietnamese each have a real picture
(image_url set and /api/thumb/<item> answers 200 with an image), and none of
their text holds a pricing word (App Store guideline 2.3.7). No dummy art is
ever a fallback: a bad edition means the run stops and is dispatched again
later. Standard library only.
"""
import argparse
import datetime
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

PRICING = re.compile(r"\b(free|sale|discount|price|prices|pricing)\b|miễn phí|giảm giá|khuyến mãi", re.I)
UA = {"User-Agent": "aidr-screenshot-preflight"}


def fetch(url, method="GET"):
    req = urllib.request.Request(url, headers=UA, method=method)
    with urllib.request.urlopen(req, timeout=30) as res:
        return res.status, res.headers.get("content-type", ""), res.read()


# An edition is one Asia/Ho_Chi_Minh calendar day (UTC+7, no daylight saving),
# so from 17:00 UTC the live edition already carries tomorrow's UTC date.
ICT = datetime.timezone(datetime.timedelta(hours=7))


def edition_day(now):
    return now.astimezone(ICT).strftime("%Y-%m-%d")


def problems(feed, today, thumb_ok, top=6):
    """The reasons the edition cannot be shot, as a list of strings. thumb_ok(item_id, image_url) -> bool, the app's own thumbnail request."""
    out = []
    tldr = feed.get("tldr") or {}
    if tldr.get("date") != today:
        out.append(f"edition date is {tldr.get('date')}, not today ({today})")
    for lang in ("en", "vi"):
        bullets = tldr.get(f"bullets_{lang}") or []
        if len(bullets) < top:
            out.append(f"{lang}: {len(bullets)} digest rows, need {top}")
        for rank, b in enumerate(bullets[:top], 1):
            where = f"{lang} row {rank}"
            if not b.get("image_url") or not b.get("image_item_id"):
                out.append(f"{where}: no real picture")
            elif not thumb_ok(b["image_item_id"], b["image_url"]):
                out.append(f"{where}: /api/thumb/{b['image_item_id'][:12]} did not return an image")
            m = PRICING.search(b.get("text", ""))
            if m:
                out.append(f"{where}: pricing word '{m.group(0)}' (guideline 2.3.7)")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="https://aidr.today")
    ap.add_argument("--top", type=int, default=6)
    ap.add_argument("--save")
    args = ap.parse_args()
    status, _, body = fetch(f"{args.base}/api/feed?days=1")
    feed = json.loads(body)

    def thumb_ok(item_id, image_url):
        query = urllib.parse.quote(image_url, safe="-._~")
        # The first request can be the one that fetches the publisher's image, so
        # a cold miss is asked again before it counts as a missing picture.
        for attempt in range(3):
            try:
                code, ctype, data = fetch(f"{args.base}/api/thumb/{item_id}?u={query}")
                if code == 200 and ctype.startswith("image/") and len(data) > 500:
                    return True
            except (urllib.error.URLError, TimeoutError):
                pass
            time.sleep(3)
        return False

    today = edition_day(datetime.datetime.now(datetime.timezone.utc))
    errors = problems(feed, today, thumb_ok, args.top)
    tldr = feed.get("tldr") or {}
    if args.save:
        keep = {"date": tldr.get("date")}
        for lang in ("en", "vi"):
            keep[lang] = [
                {"text": b.get("text"), "image_url": b.get("image_url"), "item_id": b.get("image_item_id")}
                for b in (tldr.get(f"bullets_{lang}") or [])[: args.top]
            ]
        with open(args.save, "w", encoding="utf-8") as f:
            json.dump(keep, f, ensure_ascii=False, indent=2)
    for e in errors:
        print("FAIL", e)
    print("OK" if not errors else f"{len(errors)} problem(s): the live edition cannot be shot now")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
