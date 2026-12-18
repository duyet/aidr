#!/usr/bin/env node
// Cut the owner's iPhone screen recording into one clean H.264 plate for the film.
//   node scripts/plate.mjs            -> assets/plate.mp4 and data/plate.json
// Source: capture/recording.mp4 (1206x2622, 60 fps HEVC, git-ignored).
// Cleanups: the red recording dot is painted out of the Dynamic Island, the AssistiveTouch
// button on the right edge is painted out by scripts/clean_button.py, the Huawei/xAI notification banner
// (1.6-2.5 s) and the blank loading frame (3.0 s) are cut, idle stretches are dropped.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const SRC = join(ROOT, "capture/recording.mp4");

// [label, source in, source out, speed, freeze seconds held on the last frame]
const SEGMENTS = [
  ["today", 0.3, 1.5, 1, 0],
  ["menu", 2.55, 2.98, 1, 0],
  ["paper-top", 3.1, 3.6, 1, 1.6],
  ["sections", 3.6, 8.25, 2, 1.6],
  ["earlier", 8.25, 9.7, 1.6, 0],
  ["scroll-up", 9.7, 11.85, 3, 0],
  ["read-tap", 12.2, 12.9, 1, 0],
  ["pdf", 12.9, 16.25, 2, 0],
  ["done-tap", 16.25, 16.75, 1, 0],
  ["story-tap", 18.4, 19.5, 1, 0],
  ["story", 19.5, 20.3, 1, 0],
  ["heart", 21.95, 22.95, 1, 0.6],
];

// Taps in source time and source pixels (1206x2622). Each press lands a few frames before the UI answers.
const TAPS = [
  ["logo", 0.93, 240, 252],
  ["paper-of-the-day", 2.85, 414, 417],
  ["read-the-paper", 12.52, 303, 1305],
  ["done", 16.38, 156, 252],
  ["the-story", 18.58, 258, 1449],
  ["heart", 22.4, 144, 1746],
];

let t = 0;
const plan = SEGMENTS.map(([label, a, b, speed, hold]) => {
  const run = (b - a) / speed;
  const seg = {
    label,
    src: [a, b],
    speed,
    start: +t.toFixed(3),
    run: +run.toFixed(3),
    hold,
  };
  if (hold) seg.freezeAt = +(t + run).toFixed(3);
  t += run + hold;
  seg.end = +t.toFixed(3);
  return seg;
});

const toPlate = (s) => {
  const seg = plan.find((p) => s >= p.src[0] && s <= p.src[1]);
  if (!seg) throw new Error(`source ${s}s is cut from the plate`);
  return +(seg.start + (s - seg.src[0]) / seg.speed).toFixed(3);
};
const taps = TAPS.map(([label, s, x, y]) => ({
  label,
  src: s,
  plate: toPlate(s),
  x,
  y,
}));

const parts = plan.map((p, i) => {
  const hold = p.hold ? `,tpad=stop_mode=clone:stop_duration=${p.hold}` : "";
  return `[v${i}]trim=start=${p.src[0]}:end=${p.src[1]},setpts=(PTS-STARTPTS)/${p.speed}${hold}[s${i}]`;
});
const graph = [
  `[0:v]split=${plan.length}${plan.map((_, i) => `[v${i}]`).join("")}`,
  ...parts,
  `${plan.map((_, i) => `[s${i}]`).join("")}concat=n=${plan.length}:v=1:a=0[cat]`,
  "[cat]drawbox=x=404:y=68:w=64:h=58:color=black:t=fill,fps=30,format=yuv420p[out]",
].join(";");

execFileSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-y",
    "-i",
    SRC,
    "-filter_complex",
    graph,
    "-map",
    "[out]",
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "16",
    "-movflags",
    "+faststart",
    join(ROOT, "capture/plate-raw.mp4"),
  ],
  { stdio: "inherit" }
);
// The AssistiveTouch button: see scripts/clean_button.py. PY names a Python with numpy and opencv.
execFileSync(
  process.env.PY ?? "python3",
  [
    "-I",
    join(ROOT, "scripts/clean_button.py"),
    join(ROOT, "capture/plate-raw.mp4"),
    join(ROOT, "assets/plate.mp4"),
  ],
  { stdio: "inherit" }
);
writeFileSync(
  join(ROOT, "data/plate.json"),
  `${JSON.stringify({ duration: +t.toFixed(3), segments: plan, taps }, null, 2)}\n`
);
console.log("plate", t.toFixed(3), "s");
for (const s of plan)
  console.log(
    s.label.padEnd(10),
    s.start,
    "->",
    s.end,
    s.freezeAt ? `freeze@${s.freezeAt}` : ""
  );
for (const k of taps) console.log("tap", k.label.padEnd(18), k.plate, k.x, k.y);
