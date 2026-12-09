#!/usr/bin/env node
// Fetch the shots of the iPhone 0.1.23 film into capture/ (gitignored): screenshots of the live app
// from the UI test journey of the ios workflow on master (adcc2fc3, after the 0.1.22 features and the
// 0.1.23 long-press fix). See data/shots.md.
//
//   node ios-v0.1.23/capture.mjs [run-id]     (from videos/releases/; needs gh)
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
