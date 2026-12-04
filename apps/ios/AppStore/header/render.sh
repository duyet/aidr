#!/usr/bin/env bash
# Renders the App Store product page header from store screenshots.
# Usage: render.sh <dir with en-0N-*.png> <out dir>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
chrome=${CHROME:-$(ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | tail -1)}
shots=$(cd "$1" && pwd); out=$2; mkdir -p "$out"
for lang in en vi; do
q="dir=file://$shots&lang=$lang&l1=01-feed.png&l2=04-share.png&r1=02-today.png&r2=05-weeks.png"
for size in 5244x2950 3840x1646; do
  w=${size%x*}; h=${size#*x}
  "$chrome" --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --force-device-scale-factor=1 --window-size="$w,$h" --virtual-time-budget=3000 \
    --screenshot="$out/header-$lang-$size.raw.png" "file://$here/header.html?$q" 2>/dev/null
  python3 -I - "$out/header-$lang-$size.raw.png" "$out/header-$lang-$size.png" "$w" "$h" <<'PY'
import sys
from PIL import Image
src, dst, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert("RGB")
assert im.size == (w, h), im.size
im.save(dst, optimize=True)
PY
  rm "$out/header-$lang-$size.raw.png"
done
done
ls -la "$out"
