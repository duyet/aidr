#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DIR = resolve(import.meta.dirname, "../assets/sfx");
const SR = 48000;
const out = {};
for (const file of readdirSync(DIR).filter((f) => f.endsWith(".mp3")).sort()) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", join(DIR, file), "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"], { maxBuffer: 1e8 });
  const s = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2);
  const win = SR / 200;
  const energy = [];
  for (let i = 0; i + win <= s.length; i += win / 2) {
    let e = 0;
    for (let j = 0; j < win; j++) e += s[i + j] * s[i + j];
    energy.push([e, i + win / 2]);
  }
  const max = Math.max(...energy.map(([e]) => e));
  const at = energy.find(([e]) => e >= max * 0.7)[1];
  out[file.replace(/\.mp3$/, "")] = { peak: +(at / SR).toFixed(3), duration: +(s.length / SR).toFixed(3) };
}
writeFileSync(join(DIR, "peaks.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(out);
