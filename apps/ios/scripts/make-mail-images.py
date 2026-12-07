#!/usr/bin/env python3
"""Mail-safe images for the iOS announcement email.

Email clients do not render SVG or WebP reliably, so this turns the site's
App Store badge (SVG) and the store shots (WebP) into PNG and JPEG under
apps/web/public/media/ios/mail/. Needs Pillow and a headless Chrome: set
CHROME, or it uses the Playwright chrome-headless-shell under ~/.cache/ms-playwright.

  python3 apps/ios/scripts/make-mail-images.py
"""
import os
import pathlib
import subprocess
import tempfile

from PIL import Image, ImageDraw

MEDIA = pathlib.Path(__file__).resolve().parents[2] / "web/public/media/ios"
OUT = MEDIA / "mail"
SHOTS = ["brief", "today", "share"]
SHOT_W = 360  # each phone, px; the strip is shown at half size (retina)
GAP = 28
RADIUS = 36


def chrome() -> str:
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    found = sorted(pathlib.Path.home().glob(".cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell"))
    if not found:
        raise SystemExit("no headless Chrome: set CHROME")
    return str(found[-1])


def badge(lang: str) -> None:
    svg = (MEDIA / f"app-store-badge-{lang}.svg").read_text()
    w, h = 360, 120
    html = (
        f'<html><body style="margin:0;background:transparent">'
        f'<div style="width:{w}px;height:{h}px">{svg.replace("<svg ", f"<svg style=width:{w}px;height:{h}px ", 1)}</div></body></html>'
    )
    with tempfile.TemporaryDirectory() as tmp:
        page = pathlib.Path(tmp) / "b.html"
        page.write_text(html)
        shot = pathlib.Path(tmp) / "b.png"
        subprocess.run(
            [chrome(), "--headless", "--no-sandbox", "--disable-gpu",
             "--default-background-color=00000000", f"--window-size={w},{h}",
             f"--screenshot={shot}", f"file://{page}"],
            check=True, capture_output=True,
        )
        Image.open(shot).convert("RGBA").save(OUT / f"app-store-badge-{lang}.png", optimize=True)


def strip(lang: str) -> None:
    phones = []
    for name in SHOTS:
        im = Image.open(MEDIA / f"{name}-{lang}.webp").convert("RGB")
        h = round(im.height * SHOT_W / im.width)
        im = im.resize((SHOT_W, h), Image.LANCZOS)
        mask = Image.new("L", im.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, *im.size), RADIUS, fill=255)
        phones.append((im, mask))
    height = phones[0][0].height
    width = SHOT_W * len(phones) + GAP * (len(phones) - 1)
    canvas = Image.new("RGB", (width, height), "#f5f5f5")
    for i, (im, mask) in enumerate(phones):
        canvas.paste(im, (i * (SHOT_W + GAP), 0), mask)
    canvas.save(OUT / f"app-shots-{lang}.jpg", quality=86, optimize=True, progressive=True)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for lang in ("en", "vi"):
        badge(lang)
        strip(lang)
