#!/usr/bin/env bash
# Bring a render to -14 LUFS (social feeds) with a limiter at -2 dBFS so the AAC encode never clips,
# copying the picture untouched and ending the audio with it.
#   scripts/master.sh renders/paper-of-the-day-9x16.mp4 renders/paper-of-the-day-9x16.master.mp4
set -euo pipefail
in=$1 out=$2
m=$(ffmpeg -hide_banner -i "$in" -vn -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
v() { echo "$m" | sed -n "s/.*\"$1\" : \"\(.*\)\".*/\1/p"; }
ffmpeg -v error -y -i "$in" -c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart -shortest \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(v input_i):measured_TP=$(v input_tp):measured_LRA=$(v input_lra):measured_thresh=$(v input_thresh):offset=$(v target_offset):linear=true,alimiter=limit=0.79:level=false" \
  "$out"
