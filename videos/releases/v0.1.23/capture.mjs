#!/usr/bin/env node
// Fetch the shots of the v0.1.23 film into capture/ (gitignored): the App Store captures of
// iPhone build 0.1.19 from the ios-screenshots workflow, the same pictures aidr.today/ios shows.
// The fixture stories in them are the app's listing copy (apps/ios/AppStore/screenshots.md).
//
//   node v0.1.23/capture.mjs [run-id]     (from videos/releases/; needs gh)
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname);
const RUN = process.argv[2] ?? "48019015770";
const tmp = mkdtempSync(join(tmpdir(), "aidr-shots-"));
execFileSync("gh", ["run", "download", RUN, "-R", "duyet/aidr", "-n", "appstore-screenshots", "-D", tmp], { stdio: "inherit" });
mkdirSync(join(ROOT, "capture"), { recursive: true });
for (const lang of ["en", "vi"])
  for (const [n, slug] of [["03", "story"], ["04", "share"], ["02", "today"], ["07", "customize"], ["08", "notifications"]])
    cpSync(join(tmp, "screenshots/6.3", `${lang}-${n}-${slug}.png`), join(ROOT, "capture", `${slug}-${lang}.png`));
rmSync(tmp, { recursive: true, force: true });
console.log(`shots from run ${RUN} in ${join(ROOT, "capture")}`);
