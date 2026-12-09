#!/usr/bin/env python3
"""Turn the App Store screenshots into the website images.

usage: make-site-shots.py <screenshots dir> [<out dir>]

<screenshots dir> is the downloaded appstore-screenshots artifact (it holds
6.3/ and 6.9/, or a screenshots/ folder with both) with files named
<lang>-<NN>-<slug>.png. The 6.9 folder is used when present, else 6.3. Writes
<out dir>/<name>-<lang>.webp, 600 px wide (default out dir:
apps/web/public/media/ios). Needs Pillow.

Store shot -> site name: 02-today -> today, 01-feed -> brief,
03-story -> story, 04-share -> share, 06-calendar -> calendar,
07-customize -> customize.
"""
import pathlib
import re
import sys

from PIL import Image

WIDTH = 600
SITE_NAMES = {
    "today": "today",
    "feed": "brief",
    "story": "story",
    "share": "share",
    "calendar": "calendar",
    "customize": "customize",
}
LANGS = ("en", "vi")
NAME = re.compile(r"^(en|vi)-\d\d-([a-z0-9-]+)\.png$")
DEFAULT_OUT = pathlib.Path(__file__).resolve().parents[2] / "web" / "public" / "media" / "ios"


def find_size_dir(root):
    """The folder with the largest shots: 6.9, else 6.3, searched under root."""
    for size in ("6.9", "6.3"):
        for candidate in (root / size, root / "screenshots" / size):
            if candidate.is_dir():
                return candidate
    raise SystemExit(f"no 6.9 or 6.3 folder under {root}")


def make(src, out):
    """Write every site image from src; returns the written paths."""
    shots = {}
    for path in src.glob("*.png"):
        m = NAME.match(path.name)
        if m and m.group(2) in SITE_NAMES:
            shots[(m.group(1), SITE_NAMES[m.group(2)])] = path
    missing = [f"{n}-{lang}" for lang in LANGS for n in SITE_NAMES.values() if (lang, n) not in shots]
    if missing:
        raise SystemExit("missing store shots for: " + ", ".join(missing))
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for (lang, name), path in sorted(shots.items()):
        with Image.open(path) as img:
            img = img.convert("RGB")
            height = round(img.height * WIDTH / img.width)
            img = img.resize((WIDTH, height), Image.LANCZOS)
            dest = out / f"{name}-{lang}.webp"
            img.save(dest, "WEBP", quality=82, method=6)
        written.append(dest)
    return written


def main(argv):
    if not 2 <= len(argv) <= 3:
        raise SystemExit(__doc__)
    out = pathlib.Path(argv[2]) if len(argv) == 3 else DEFAULT_OUT
    for dest in make(find_size_dir(pathlib.Path(argv[1])), out):
        print(dest)


if __name__ == "__main__":
    main(sys.argv)
