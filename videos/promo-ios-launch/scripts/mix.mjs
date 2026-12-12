#!/usr/bin/env node
// Mix a cut's audio from the <audio> tags in its index.html (start, volume, duration), the same sum the renderer
// makes, and write it over the render's own audio. This lets a sound-only change (a cue moved a frame, a level)
// ship without capturing the picture again: run scripts/build.mjs, then this, then scripts/master.sh.
//   node scripts/mix.mjs <cut dir> <render.mp4> <out.mp4>      e.g.  node scripts/mix.mjs . renders/raw-en-16x9.mp4 renders/aidr-ios-launch-en-16x9.mp4
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [dir, video, out] = process.argv.slice(2);
const root = resolve(dir);
const html = readFileSync(join(root, "index.html"), "utf8");
const total = Number(
  /data-composition-id="main" data-start="0" data-duration="([\d.]+)"/.exec(
    html
  )[1]
);
const tags = [
  ...html.matchAll(
    /<audio id="([^"]+)" src="([^"]+)" data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*data-volume="([\d.]+)"/g
  ),
].map(([, id, src, start, duration, volume]) => ({
  id,
  src,
  start: Number(start),
  duration: Number(duration),
  volume: Number(volume),
}));
if (!tags.length)
  throw new Error(`no <audio> tags in ${join(root, "index.html")}`);
const inputs = tags.flatMap((t) => ["-i", join(root, t.src)]);
const chains = tags.map(
  (t, i) =>
    `[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${t.duration},volume=${t.volume},adelay=${Math.round(t.start * 1000)}:all=1[a${i}]`
);
const graph = `${chains.join(";")};${tags.map((_, i) => `[a${i}]`).join("")}amix=inputs=${tags.length}:normalize=0:duration=longest,atrim=0:${total},alimiter=limit=0.95:level=false[mix]`;
execFileSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-y",
    "-i",
    video,
    ...inputs,
    "-filter_complex",
    graph,
    "-map",
    "0:v",
    "-map",
    "[mix]",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "256k",
    "-ar",
    "48000",
    "-t",
    String(total),
    "-movflags",
    "+faststart",
    out,
  ],
  { stdio: "inherit" }
);
console.log("mixed", tags.length, "audio clips over", video, "->", out);
