#!/usr/bin/env node
// Render an edition at 4K: both formats to MP4, and both cover stills to PNG.
// Writes editions/<date>/renders/ (ignored by git). Renders run one at a time (4K Chrome is heavy).
// Usage: node scripts/render.mjs 2026-10-02 [--lang vi|visub] [--only 9x16] [--quality draft]
// --lang visub renders its formats only (16:9) and its cover, at its own resolution (1080p).
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { missingFills } from "./fill.mjs";
import { cutOf, formatsOf } from "./lang.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const HF = ["--yes", "hyperframes@0.8.96"];
const date = process.argv[2];
if (!date)
  throw new Error(
    "usage: render.mjs <date> [--lang vi] [--only fmt] [--quality q]"
  );
const arg = (n) =>
  process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null;
const cut = cutOf(process.argv);
const config = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
const dir = join(ROOT, "editions", date);
const renders = join(dir, "renders");
mkdirSync(renders, { recursive: true });

for (const fmt of formatsOf(cut, config)) {
  if (arg("--only") && arg("--only") !== fmt) continue;
  const resolution = cut.resolution?.[fmt] ?? config.formats[fmt].resolution;
  const cover = join(dir, cut.out, `cover-${fmt}`);
  const seq = join(dir, cut.out, `cover-${fmt}-frames`);
  rmSync(seq, { recursive: true, force: true });
  execFileSync(
    "npx",
    [
      ...HF,
      "render",
      "--resolution",
      resolution,
      "--format",
      "png-sequence",
      "--fps",
      "1",
      "--output",
      seq,
    ],
    { cwd: cover, stdio: "inherit" }
  );
  const png = readdirSync(seq)
    .filter((n) => n.endsWith(".png"))
    .sort()[0];
  copyFileSync(join(seq, png), join(renders, cut.cover(date, fmt)));

  const out = join(renders, cut.video(date, fmt));
  const noFill = missingFills(join(dir, cut.out, fmt));
  if (noFill.length)
    throw new Error(
      `${cut.out}/${fmt}: no baked fill for ${noFill.join(", ")}; build.mjs needs ffmpeg (a CSS blur costs ~1.5 s per 4K frame)`
    );
  execFileSync(
    "npx",
    [
      ...HF,
      "render",
      "--resolution",
      resolution,
      "--quality",
      arg("--quality") ?? "high",
      "--fps",
      String(config.fps),
      "--output",
      out,
    ],
    {
      cwd: join(dir, cut.out, fmt),
      stdio: "inherit",
    }
  );
  console.log(`✓ ${out}`);
}
