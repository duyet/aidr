#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname);
const RUN = process.argv[2] ?? "48254837903";
const tmp = mkdtempSync(join(tmpdir(), "aidr-shots-"));
execFileSync("gh", ["run", "download", RUN, "-R", "duyet/aidr", "-n", "ios-screenshots", "-D", tmp], { stdio: "inherit" });
mkdirSync(join(ROOT, "capture"), { recursive: true });
for (const [from, slug] of [["interaction-peek-menu", "peek"], ["story-top-en", "story"], ["story-tag-screen-en", "tags"]])
  cpSync(join(tmp, `${from}.png`), join(ROOT, "capture", `${slug}-en.png`));
rmSync(tmp, { recursive: true, force: true });
console.log(`shots from run ${RUN} in ${join(ROOT, "capture")}`);
