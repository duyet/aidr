#!/usr/bin/env node
// Measure a music file: tempo, the time of the first beat, and loudness per 2 s.
//   node scripts/beats.mjs assets/music/track.mp3 [minBpm maxBpm]
// build.mjs trims the bed by the first-beat offset so beats sit on the 0.5 s grid.
import { execFileSync } from "node:child_process";

const file = process.argv[2];
const SR = 8000,
  HOP = 80;
const pcm = (filter) => {
  const b = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-af",
      filter,
      "-ac",
      "1",
      "-ar",
      String(SR),
      "-f",
      "s16le",
      "-",
    ],
    { maxBuffer: 1 << 28 }
  );
  return new Int16Array(b.buffer, b.byteOffset, b.length >> 1);
};
const env = (a) => {
  const e = [];
  for (let i = 0; i + HOP <= a.length; i += HOP) {
    let s = 0;
    for (let j = i; j < i + HOP; j++) s += a[j] * a[j];
    e.push(Math.sqrt(s / HOP));
  }
  return e;
};
const low = env(pcm("lowpass=f=160"));
const onset = low.map((v, i) => Math.max(0, v - (low[i - 1] ?? 0)));
let best = { score: 0 };
const [lo, hi] = [
  Number(process.argv[3] ?? 100),
  Number(process.argv[4] ?? 140),
];
for (let bpm = lo; bpm <= hi; bpm += 0.25) {
  const period = 6000 / bpm; // hops per beat
  for (let ph = 0; ph < period; ph++) {
    let score = 0;
    for (let t = ph; t < onset.length; t += period)
      score += onset[Math.round(t)] ?? 0;
    score /= onset.length / period;
    if (score > best.score)
      best = { score, bpm, first: +(ph / 100).toFixed(2) };
  }
}
const full = env(pcm("anull"));
const bars = [];
for (let t = 0; t + 200 <= full.length; t += 200)
  bars.push(
    Math.round(
      20 *
        Math.log10(
          full.slice(t, t + 200).reduce((a, b) => a + b, 0) / 200 / 32768
        )
    )
  );
console.log(
  JSON.stringify({ bpm: best.bpm, firstBeat: best.first, dbPer2s: bars })
);
