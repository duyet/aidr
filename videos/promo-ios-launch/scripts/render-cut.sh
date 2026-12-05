#!/usr/bin/env bash
# Render one of the later cuts end to end: picture, the audio tags mixed over it, loudness, and its cover still.
#   scripts/render-cut.sh tour-en-16x9          (after node scripts/cuts.mjs; one render at a time on this host)
# Writes cuts/<name>/renders/aidr-ios-<name>.mp4 and cover-<name>.png (plus a 1280x720 thumbnail for 16:9).
set -euo pipefail
name="$1"
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$root/cuts/$name"
free=$(awk '/MemAvailable/ {print int($2/1048576)}' /proc/meminfo)
[ "$free" -ge 4 ] || { echo "only ${free} GB available; not rendering" >&2; exit 1; }
case "$name" in *-16x9) res=landscape ;; *) res=portrait ;; esac
mkdir -p "$dir/renders"
(cd "$dir" && npx --yes hyperframes@0.8.181 render -w 2 -q high --resolution "$res" -o "renders/raw-$name.mp4" --quiet)
node "$root/scripts/mix.mjs" "$dir" "$dir/renders/raw-$name.mp4" "$dir/renders/aidr-ios-$name.mp4"
"$root/scripts/master.sh" "$dir/renders/aidr-ios-$name.mp4"
snap="$(mktemp -d)"
(cd "$dir/cover" && npx --yes hyperframes@0.8.181 snapshot . -o "$snap" --at 0.5 --no-end --describe false >/dev/null)
cp "$snap"/frame-*.png "$dir/renders/cover-$name.png"
[ "$res" = landscape ] && ffmpeg -v error -y -i "$dir/renders/cover-$name.png" -vf scale=1280:720 "$dir/renders/cover-$name-1280.png"
rm -rf "$snap"
echo "done $name"
