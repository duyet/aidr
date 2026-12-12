#!/usr/bin/env node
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
  for (const [n, slug] of [["01", "feed"], ["03", "story"], ["04", "share"], ["07", "customize"], ["08", "notifications"]])
    cpSync(join(tmp, "screenshots/6.3", `${lang}-${n}-${slug}.png`), join(ROOT, "capture", `${slug}-${lang}.png`));
rmSync(tmp, { recursive: true, force: true });
console.log(`shots from run ${RUN} in ${join(ROOT, "capture")}`);
