#!/usr/bin/env node
// Cut the owner's iPhone screen recording into one clean H.264 plate for the film.
//   node scripts/plate.mjs            -> assets/plate.mp4 and data/plate.json
// Source: capture/recording.mp4 (1206x2622, 60 fps HEVC, git-ignored), the owner's second recording
// (18 Dec 2026, 19:41). Cleanups: the red recording dot is painted out of the Dynamic Island and the
// AssistiveTouch button is painted out by scripts/clean_button.py. Kept: Today and the brief, a story,
// "pull for next story" twice, back to Today, the Feed tab, a heart and two card swipes. Cut: idle holds,
// the rest of the Feed list, the Grok 3 wrongful-death card (the cut goes from the hearted card into the swipe past it) and the
// Mistral story page, which says "No English AI;DR for this story yet."
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const SRC = join(ROOT, "capture/recording.mp4");

// [label, source in, source out, speed, freeze seconds held on the last frame]
const SEGMENTS = [
  ["today", 0.0, 1.45, 1, 2.6],
  ["brief", 1.4, 5.5, 2.5, 0],
  ["tap-story", 5.5, 6.6, 1, 0],
  ["story", 6.6, 8.9, 1.6, 0],
  ["pull-1", 8.9, 10.4, 1, 0],
  ["arena", 10.4, 12.4, 2.5, 0],
  ["pull-2", 12.4, 13.7, 1, 0],
  ["back", 14.3, 15.3, 1, 0],
  ["feed", 15.6, 16.5, 1, 0],
  ["heart", 16.6, 18.2, 1, 0.5],
  ["next-card", 23.92, 24.8, 1, 0.5],
];

// Gestures in source time and source pixels (1206x2622). A tap presses at `at`; a drag puts the
// finger down at `at` on (x, y) and lifts at `to.at` on (to.x, to.y). Presses land a few frames
// before the UI answers.
const GESTURES = [
  { label: "story", at: 5.95, x: 420, y: 1625 },
  {
    label: "pull-1",
    at: 9.0,
    x: 640,
    y: 2150,
    to: { at: 9.72, x: 640, y: 1450 },
  },
  {
    label: "pull-2",
    at: 12.55,
    x: 640,
    y: 2150,
    to: { at: 13.1, x: 640, y: 1450 },
  },
  { label: "back", at: 14.42, x: 112, y: 252 },
  { label: "feed-tab", at: 15.02, x: 476, y: 2460 },
  {
    label: "swipe-up",
    at: 15.7,
    x: 640,
    y: 2050,
    to: { at: 15.92, x: 640, y: 1350 },
  },
  { label: "heart", at: 17.76, x: 860, y: 2176 },
  {
    label: "swipe-next",
    at: 23.92,
    x: 640,
    y: 1950,
    to: { at: 24.0, x: 640, y: 1150 },
  },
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
const gestures = GESTURES.map((g) => ({
  ...g,
  at: toPlate(g.at),
  ...(g.to && { to: { ...g.to, at: toPlate(g.to.at) } }),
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
  `${JSON.stringify({ duration: +t.toFixed(3), segments: plan, gestures }, null, 2)}\n`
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
for (const g of gestures)
  console.log(
    g.to ? "drag" : "tap ",
    g.label.padEnd(10),
    g.at,
    g.to ? `-> ${g.to.at}` : ""
  );
