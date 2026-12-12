#!/usr/bin/env node
// Where does the picture change most after each move starts? Prints, for each time given, the frame in the next
// 12 frames with the largest frame-to-frame change, as an offset in seconds. Used to set MOVE in scripts/build.mjs.
//   node scripts/hits.mjs renders/raw-en-16x9.mp4 4.85 5.3 7 8 10 15 17
import { spawnSync } from "node:child_process";

const [file, ...times] = process.argv.slice(2);
const out = spawnSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-i",
    file,
    "-vf",
    "scale=480:-2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-",
    "-f",
    "null",
    "-",
  ],
  { maxBuffer: 1 << 26 }
).stdout.toString();
const diff = [...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
for (const t of times.map(Number)) {
  const f0 = Math.round(t * 30);
  let best = f0;
  for (let f = f0; f < f0 + 12; f++)
    if ((diff[f] ?? 0) > (diff[best] ?? 0)) best = f;
  console.log(
    t.toFixed(2),
    "peak at frame",
    best,
    "offset",
    ((best - f0) / 30).toFixed(3),
    "s",
    "| diffs",
    diff
      .slice(f0, f0 + 8)
      .map((d) => d.toFixed(1))
      .join(" ")
  );
}
