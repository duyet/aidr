#!/usr/bin/env bash
# Renders the App Store creative assets: the product page header (3840x1646)
# and the search results image (3840x2560), EN and VI.
# Usage: render.sh <out dir> [screenshot dir]  (defaults to shots/: today-<lang>.webp
# and feed-<lang>.webp, the 6.9 inch <lang>-02-today and <lang>-01-feed captures of
# the ios-screenshots artifact at full width, so the screens stay sharp at 3840 px)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
chrome=${CHROME:-$(ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | tail -1)}
out=$1; mkdir -p "$out"
shots=$(cd "${2:-$here/shots}" && pwd)
for lang in en vi; do
for spec in header:3840x1646 search:3840x2560; do
  name=${spec%:*}; size=${spec#*:}; w=${size%x*}; h=${size#*x}
  "$chrome" --headless=new --no-sandbox --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --force-device-scale-factor=1 --window-size="$w,$h" --virtual-time-budget=5000 \
    --screenshot="$out/$name-$lang.raw.png" "file://$here/$name.html?dir=file://$shots&lang=$lang" 2>/dev/null
  # Apple refuses an alpha channel.
  python3 -I - "$out/$name-$lang.raw.png" "$out/$name-$lang.png" "$w" "$h" <<'PY'
import sys
from PIL import Image
src, dst, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert("RGB")
assert im.size == (w, h), im.size
im.save(dst, optimize=True)
PY
  rm "$out/$name-$lang.raw.png"
done
done
ls -la "$out"
