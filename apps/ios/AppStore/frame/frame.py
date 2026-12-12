#!/usr/bin/env python3
"""Frame the App Store screenshots: caption on the brand yellow, the screen unchanged.

usage: frame.py <raw dir> <out dir>

<raw dir> holds the captures of ios-screenshots.yml, 6.3/ and 6.9/, each
<lang>-<NN>-<slug>.png. <out dir> gets 6.3/, 6.5/ and 6.9/ with the same names,
rendered by frame.html in headless Chrome (CHROME, else Google Chrome or the
Playwright Chromium) and flattened to RGB. The 6.9 and 6.5 inch sets use the
6.9 inch capture, the 6.3 inch set its own. Captions come from the shot table
of screenshots.md. Standard library only.
"""
import os
import pathlib
import re
import shutil
import struct
import subprocess
import sys
import urllib.parse

HERE = pathlib.Path(__file__).resolve().parent
SHOTS_DOC = HERE.parent / "screenshots.md"
FLATTEN = HERE.parent.parent / "scripts" / "flatten-png.py"
# Output class -> (capture class, width, height).
TARGETS = {"6.9": ("6.9", 1320, 2868), "6.5": ("6.9", 1284, 2778), "6.3": ("6.3", 1206, 2622)}
NAME = re.compile(r"^(en|vi)-(\d\d)-([a-z0-9-]+)\.png$")
ROW = re.compile(r"^\|\s*(\d\d)\s*\|\s*`([a-z0-9-]+)`\s*\|[^|]*\|([^|]*)\|([^|]*)\|")


def captions(doc=SHOTS_DOC):
    """{(lang, "NN-slug"): caption} from the shot table of screenshots.md."""
    out = {}
    for line in doc.read_text(encoding="utf-8").splitlines():
        m = ROW.match(line)
        if m:
            key = f"{m.group(1)}-{m.group(2)}"
            out[("en", key)] = m.group(3).strip()
            out[("vi", key)] = m.group(4).strip()
    return out


def chrome():
    for path in (
        os.environ.get("CHROME"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        *sorted(pathlib.Path.home().glob(".cache/ms-playwright/chromium-*/chrome-linux*/chrome")),
        shutil.which("chromium"),
        shutil.which("google-chrome"),
    ):
        if path and pathlib.Path(path).exists():
            return str(path)
    sys.exit("frame.py: no Chrome found; set CHROME")


def png_size(path):
    return struct.unpack(">II", path.read_bytes()[16:24])


def main(raw, out):
    raw, out = pathlib.Path(raw), pathlib.Path(out)
    caps, browser, page = captions(), chrome(), (HERE / "frame.html").as_uri()
    made = 0
    for cls, (source, width, height) in TARGETS.items():
        src_dir = raw / source
        if not src_dir.is_dir():
            continue
        (out / cls).mkdir(parents=True, exist_ok=True)
        for shot in sorted(src_dir.glob("*.png")):
            m = NAME.match(shot.name)
            if not m:
                continue
            caption = caps.get((m.group(1), f"{m.group(2)}-{m.group(3)}"))
            if not caption:
                sys.exit(f"frame.py: no caption for {shot.name} in {SHOTS_DOC.name}")
            dest = out / cls / shot.name
            query = urllib.parse.urlencode({"src": shot.resolve().as_uri(), "h": caption})
            subprocess.run(
                [browser, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                 "--allow-file-access-from-files", "--force-device-scale-factor=1",
                 f"--window-size={width},{height}", "--virtual-time-budget=8000",
                 f"--screenshot={dest}", f"{page}?{query}"],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
            )
            if png_size(dest) != (width, height):
                sys.exit(f"frame.py: {dest} is {png_size(dest)}, want {(width, height)}")
            made += 1
    if not made:
        sys.exit(f"frame.py: no captures under {raw}")
    subprocess.run([sys.executable, str(FLATTEN), *map(str, sorted(out.glob("*/*.png")))], check=True)
    print(f"framed {made} screenshots into {out}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
