#!/usr/bin/env bash
# Render the v0.1.23 film cuts at 1080p, one at a time with one worker (shared low-memory host), plus a
# caption-free cover still per cut from the composition's #cover hook at data-cover-at.
#
#   v0.1.23/render.sh [en:16x9 en:9x16 vi:16x9 vi:9x16]     (from videos/releases/; build.mjs first)
#
# Stops before a render when MemAvailable is under 4 GB. Output: v0.1.23/renders/aidr-v0.1.23-<lang>-<ratio>.mp4
# and -cover.png.
set -euo pipefail
cd "$(dirname "$0")/.."
v=v0.1.23
out="$v/renders"
mkdir -p "$out"
cuts=("$@"); [[ ${#cuts[@]} -eq 0 ]] && cuts=(en:16x9 en:9x16 vi:16x9 vi:9x16)
for cut in "${cuts[@]}"; do
  lang="${cut%%:*}"; ratio="${cut#*:}"
  dir="$v"; [[ "$lang" != en ]] && dir="$dir-$lang"; [[ "$ratio" == 9x16 ]] && dir="$dir-9x16"
  res=landscape; size=1920:1080; [[ "$ratio" == 9x16 ]] && res=portrait && size=1080:1920
  free=$(awk '/MemAvailable/ {print $2}' /proc/meminfo)
  (( free >= 4000000 )) || { echo "MemAvailable $((free / 1024)) MB, under 4 GB: stopping before $cut" >&2; exit 1; }
  name="aidr-$v-$lang-$ratio"
  (cd "$dir" && npx --yes hyperframes@0.8.96 render --workers 1 --low-memory-mode --resolution "$res" --quality high --output "../$out/$name.mp4" --quiet >/dev/null)
  at=$(grep -o 'data-cover-at="[0-9.]*"' "$dir/index.html" | grep -o '[0-9.]*')
  tmp=$(mktemp -d)
  for f in "$dir"/*; do [[ "$(basename "$f")" == index.html || "$(basename "$f")" == renders ]] || ln -s "$(realpath "$f")" "$tmp/"; done
  sed 's|</head>|<style>.cap { display: none !important; } #cover { display: block !important; }</style></head>|' "$dir/index.html" > "$tmp/index.html"
  npx --yes hyperframes@0.8.96 snapshot "$tmp" --at "$at" --no-end --describe false --output "$tmp/snap" >/dev/null
  ffmpeg -v error -y -i "$(ls "$tmp"/snap/frame-*.png | head -1)" -vf "scale=$size:flags=lanczos" "$out/$name-cover.png"
  rm -rf "$tmp"
  echo "$name $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$out/$name.mp4")s"
done
