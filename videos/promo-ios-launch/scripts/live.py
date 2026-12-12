#!/usr/bin/env python3
"""Stage the live-content captures for the later cuts (scripts/cuts.mjs) into assets/live/ (ignored by git: the
captures carry publisher photos).

  gh run download 47468683483 -n ios-screenshots -D <dir>      # iOS UI tests on master, 2026-12-05, live aidr.today
  python3 -I scripts/live.py <dir> assets/live

Each capture is a 1206x2622 simulator screenshot (iPhone 17 Pro) of the app reading the live edition of
2026-12-05. They are copied as WebP, unchanged. stream-<lang>.webp is the Today list's rows from two captures,
one under the other, for the shots where the list rushes past.
"""
import sys
from pathlib import Path
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
BOTH = ["brief-cover", "brief-story", "brief-end", "today-top", "today-ranked", "today-chip", "today-search", "story-summary",
        "story-share-menu", "story-share-composer-1", "story-share-composer-2", "story-share-card", "archive-weeks",
        "archive-calendar", "archive-day", "account-signed-out"]
ONE = ["brief-story-plain-en", "settings-storage-en", "settings-notify-vi", "today-offline",
       "settings-language-first-en", "settings-language-switched-vi"]
for name in [f"{n}-{lang}" for n in BOTH for lang in ("en", "vi")] + ONE:
    Image.open(src / f"{name}.png").convert("RGB").save(out / f"{name}.webp", quality=92, method=4)
# The rows of the Today list, without the app's header: ranks 01 to 05 from the top of the list, 08 to 12 from further down.
for lang in ("en", "vi"):
    parts = [Image.open(src / f"today-top-{lang}.png").convert("RGB").crop((0, 895, 1206, 2370)),
             Image.open(src / f"today-ranked-{lang}.png").convert("RGB").crop((0, 330, 1206, 1960))]
    strip = Image.new("RGB", (1206, sum(p.height for p in parts)), "white")
    y = 0
    for p in parts:
        strip.paste(p, (0, y))
        y += p.height
    strip.resize((804, round(strip.height * 804 / 1206)), Image.LANCZOS).save(out / f"stream-{lang}.webp", quality=90, method=4)
print("staged", len(list(out.glob("*.webp"))), "files in", out)
