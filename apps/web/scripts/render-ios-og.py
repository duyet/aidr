#!/usr/bin/env python3
"""Render the /ios share card (1200 x 630 JPEG, EN and VI) from the real
iPhone screenshots in public/media/ios.

    python3 apps/web/scripts/render-ios-og.py

Needs Chromium (CHROME=/path/to/chrome to pick one) and Pillow. Writes
public/media/ios/og-iphone-v<N>-<lang>.jpg. The name is the cache key: when
the card changes, bump VERSION here and in src/lib/ios-app.ts, and move the
_headers rule to the new names.
"""

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

VERSION = 1
WEB = Path(__file__).resolve().parent.parent
MEDIA = WEB / "public" / "media" / "ios"
FONT = WEB / "src" / "fonts" / "source" / "inter-opsz-wght.woff2"
LOGO = WEB / "public" / "logo-icon.png"

COPY = {
    "en": {
        "title": "AI;DR for iPhone",
        "lead": "One ranked edition of AI news a day, in English and Vietnamese.",
        "meta": "On the App Store · iOS 18 or later",
    },
    "vi": {
        "title": "AI;DR cho iPhone",
        "lead": "Mỗi ngày một số báo tin AI đã xếp hạng, bằng tiếng Anh và tiếng Việt.",
        "meta": "Có trên App Store · iOS 18 trở lên",
    },
}

TEMPLATE = """<!doctype html>
<html lang="{lang}"><head><meta charset="utf-8"><style>
@font-face {{ font-family: Inter; src: url("{font}") format("woff2"); font-weight: 100 900; }}
* {{ margin: 0; box-sizing: border-box; }}
html, body {{ width: 1200px; height: 630px; overflow: hidden; }}
body {{
  font-family: Inter, sans-serif; color: #1f1e1d;
  background:
    radial-gradient(circle at 82% 38%, rgb(245 197 24 / 0.42), transparent 46%),
    #f4f2eb;
  position: relative;
}}
.copy {{ position: absolute; left: 72px; top: 0; bottom: 0; width: 520px;
  display: flex; flex-direction: column; justify-content: center; }}
.brand {{ display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 26px; letter-spacing: -0.01em; }}
.brand img {{ width: 64px; height: 64px; border-radius: 14px; }}
h1 {{ margin-top: 30px; font-size: 64px; line-height: 1.04; font-weight: 650; letter-spacing: -0.03em; }}
p.lead {{ margin-top: 22px; font-size: 27px; line-height: 1.38; color: #3d3d3a; }}
p.meta {{ margin-top: 30px; font-size: 19px; font-weight: 500; color: #64635d; }}
.phone {{ position: absolute; width: 250px; padding: 8px; border-radius: 37px / 17px;
  background: #141413; box-shadow: 0 30px 60px -20px rgb(0 0 0 / 0.45), 0 2px 4px rgb(0 0 0 / 0.15); }}
.phone img {{ display: block; width: 100%; border-radius: 30px / 14px; }}
.phone i {{ position: absolute; top: 15px; left: 50%; width: 70px; height: 18px; margin-left: -35px; border-radius: 9px; background: #000; }}
.p1 {{ left: 640px; top: 96px; transform: rotate(-7deg); }}
.p3 {{ left: 930px; top: 110px; transform: rotate(7deg); }}
.p2 {{ left: 782px; top: 50px; width: 262px; z-index: 2; }}
</style></head><body>
<div class="copy">
  <div class="brand"><img src="{logo}" alt=""></div>
  <h1>{title}</h1>
  <p class="lead">{lead}</p>
  <p class="meta">{meta}</p>
</div>
<div class="phone p1"><img src="{brief}" alt=""><i></i></div>
<div class="phone p3"><img src="{story}" alt=""><i></i></div>
<div class="phone p2"><img src="{today}" alt=""><i></i></div>
</body></html>
"""


def chrome() -> str:
    for name in (os.environ.get("CHROME"), "chromium", "google-chrome", "chrome-headless-shell"):
        if name and shutil.which(name):
            return shutil.which(name)  # type: ignore[return-value]
    sys.exit("Chromium not found; set CHROME=/path/to/chrome")


def render(lang: str, work: Path) -> Path:
    html = TEMPLATE.format(
        lang=lang,
        font=FONT.as_uri(),
        logo=LOGO.as_uri(),
        today=(MEDIA / f"today-{lang}.webp").as_uri(),
        brief=(MEDIA / f"brief-{lang}.webp").as_uri(),
        story=(MEDIA / f"story-{lang}.webp").as_uri(),
        **COPY[lang],
    )
    page = work / f"og-{lang}.html"
    page.write_text(html, encoding="utf-8")
    png = work / f"og-{lang}.png"
    subprocess.run(
        [
            chrome(),
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            "--allow-file-access-from-files",
            "--force-device-scale-factor=1",
            "--window-size=1200,630",
            "--virtual-time-budget=3000",
            f"--screenshot={png}",
            page.as_uri(),
        ],
        check=True,
        capture_output=True,
    )
    out = MEDIA / f"og-iphone-v{VERSION}-{lang}.jpg"
    Image.open(png).convert("RGB").save(out, "JPEG", quality=86, optimize=True, progressive=True)
    return out


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        for lang in ("en", "vi"):
            out = render(lang, Path(tmp))
            size = Image.open(out).size
            assert size == (1200, 630), f"{out.name} is {size}"
            print(f"{out.relative_to(WEB)} {out.stat().st_size} B")


if __name__ == "__main__":
    main()
