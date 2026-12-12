import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { POOLS } from "./looks/sound.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const SOUND = join(ROOT, "scripts", "looks", "sound.mjs");
const config = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
const r3 = (n) => Math.round(n * 1000) / 1000;
export const FRAME = 1 / 30;
const PEAK_HOP = 0.005;
export const PEAK_DB = 1.5;
const db = (v) => 20 * Math.log10(v + 1e-12);

export function decode(file, rate) {
  const buf = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-ac",
      "1",
      "-ar",
      String(rate),
      "-f",
      "f32le",
      "-",
    ],
    { maxBuffer: 1 << 30 }
  );
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
}

function rmsEnvelope(x, rate, win, hop) {
  const [w, h] = [Math.round(rate * win), Math.round(rate * hop)];
  const env = [];
  for (let i = 0; i + w <= x.length; i += h) {
    let s = 0;
    for (let j = i; j < i + w; j++) s += x[j] * x[j];
    env.push(Math.sqrt(s / w));
  }
  return env;
}

export function loudness(x, win, hop) {
  const env = rmsEnvelope(x, 48000, win, hop);
  return env.map((v, i) => ({ t: i * hop + win / 2, db: db(v) }));
}

export function peakOf(x) {
  const frames = loudness(x, FRAME, PEAK_HOP);
  const loudest = Math.max(...frames.map((f) => f.db));
  const at = frames.find((f) => f.db >= loudest - PEAK_DB).t;
  const inside = loudness(x, 0.01, PEAK_HOP).filter(
    (w) => Math.abs(w.t - at) <= (FRAME - 0.01) / 2
  );
  return r3(inside.reduce((a, b) => (b.db > a.db ? b : a)).t);
}

function levelOf(file) {
  const out = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-af",
      "apad=pad_dur=0.5,ebur128=metadata=1,ametadata=print:key=lavfi.r128.M:file=-",
      "-f",
      "null",
      "-",
    ],
    { maxBuffer: 1 << 26 }
  ).toString();
  const m = [...out.matchAll(/lavfi\.r128\.M=(-?[\d.]+)/g)].map((x) =>
    Number(x[1])
  );
  return Math.round(Math.max(...m) * 10) / 10;
}

function main() {
  const sfxDir = resolve(ROOT, config.sfx.dir);
  const manifest = JSON.parse(
    readFileSync(join(sfxDir, "manifest.json"), "utf8")
  );
  const rows = Object.entries(manifest).map(([name, { file }]) => {
    const x = decode(join(sfxDir, file), 48000);
    return {
      name,
      peak: peakOf(x),
      level: levelOf(join(sfxDir, file)),
      hit: db(Math.max(...rmsEnvelope(x, 48000, 0.05, 0.005))),
      hash: createHash("sha1")
        .update(Buffer.from(x.buffer, x.byteOffset, x.byteLength))
        .digest("hex"),
    };
  });
  console.log("effect               peak s   level LUFS   same audio as");
  for (const r of rows) {
    const same = rows
      .filter((o) => o !== r && o.hash === r.hash)
      .map((o) => o.name);
    console.log(
      `${r.name.padEnd(20)} ${r.peak.toFixed(3).padStart(6)}   ${r.level.toFixed(1).padStart(10)}   ${same.join(", ")}`
    );
  }
  const pooled = new Set(Object.values(POOLS).flat());
  const table = `export const SFX = {\n${rows
    .filter((r) => pooled.has(r.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(
      (r) =>
        `  ${/^\w+$/.test(r.name) ? r.name : JSON.stringify(r.name)}: { peak: ${r.peak}, level: ${r.level} },\n`
    )
    .join("")}};`;
  if (process.argv.includes("--write")) {
    const src = readFileSync(SOUND, "utf8");
    writeFileSync(
      SOUND,
      src.replace(/export const SFX = \{\n[\s\S]*?\n\};/, table)
    );
    console.log(`\nwrote the SFX table to ${SOUND}`);
  } else console.log(`\n${table}`);
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  console.log(
    "\nhit level after gain (max 50 ms RMS, dB): a check on `level` with another window"
  );
  for (const [cue, pool] of Object.entries(POOLS)) {
    const hits = pool.map(
      (n) => byName[n].hit + byName[pool[0]].level - byName[n].level
    );
    const spread = Math.max(...hits) - Math.min(...hits);
    console.log(
      `${cue.padEnd(8)} ${pool.map((n, i) => `${n} ${hits[i].toFixed(1)}`).join(", ")} · spread ${spread.toFixed(1)}`
    );
  }

  const RATE = 24000;
  const HOP = 0.01;
  const bedFile = resolve(ROOT, config.music.file);
  const bed = decode(bedFile, RATE);
  const duration = r3(bed.length / RATE);
  const energy = rmsEnvelope(bed, RATE, HOP, HOP).map((v) => db(v));
  const onset = energy.map((v, i) => (i ? Math.max(0, v - energy[i - 1]) : 0));
  let lag = 0;
  let best = -1;
  for (let l = Math.round(0.2 / HOP); l <= Math.round(1 / HOP); l++) {
    let s = 0;
    for (let i = l; i < onset.length; i++) s += onset[i] * onset[i - l];
    if (s > best) [best, lag] = [s, l];
  }
  const fold = new Array(lag).fill(0);
  onset.forEach((v, i) => {
    fold[i % lag] += v;
  });
  const phase = fold.indexOf(Math.max(...fold));
  const grid = lag * HOP;
  const mean = (a, b) => {
    const s = energy.slice(
      Math.max(0, Math.round(a / HOP)),
      Math.round(b / HOP)
    );
    return s.reduce((p, c) => p + c, 0) / s.length;
  };
  const PHRASE = 32 * grid;
  const attack = (t) => {
    const i = Math.round(t / HOP);
    return Math.max(
      ...[0, 1, 2, 3, 4].map((k) => energy[i + k] - energy[i + k - 3])
    );
  };
  const gridAttacks = [];
  for (let t = phase * HOP; t < duration - 1; t += grid)
    gridAttacks.push(attack(t));
  const typical = [...gridAttacks].sort((a, b) => a - b)[
    gridAttacks.length >> 1
  ];
  const bins = [];
  for (let t = 0; t + 0.25 <= duration; t += 0.25) bins.push(mean(t, t + 0.25));
  const median = [...bins].sort((a, b) => a - b)[bins.length >> 1];
  const full = (s) =>
    bins.slice(s / 0.25, (s + 2) / 0.25).every((b) => b >= median - 12);
  console.log(
    `\nbed ${duration} s · grid ${r3(grid)} s (${Math.round(60 / grid / 2)} BPM eighths), phase ${r3(phase * HOP)} s · phrase ${r3(PHRASE)} s · median grid attack ${typical.toFixed(1)} dB`
  );
  console.log("phrase start   attack dB   opens full   longest cut that fits");
  for (let s = 0; s + 60 <= duration; s += Math.round(PHRASE)) {
    const rise = s ? attack(s).toFixed(1) : "-";
    console.log(
      `${String(s).padStart(12)}   ${rise.padStart(9)}   ${full(s) ? "yes" : "no "}          ${r3(duration - s)} s`
    );
  }
}

if (resolve(process.argv[1] ?? "") === import.meta.filename) main();
