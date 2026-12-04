// Test hooks (launch arguments that fake data, open sheets or reset state) must
// not reach a Release build: App Store guideline 2.5.19, checklist 3.10.
// Every use sits inside an #if DEBUG region; this fails on one that does not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOOK = /aidr\.ui\.|AIDR_FIXTURE|SettingsHooks\.|AppStoreFixture\.installIfRequested|ReadStateStore\.resetKey/;
// The definitions: the hook lists themselves and the fixture, which compiles its trigger out.
const SKIP = new Set(["AIDRKit/Sources/AIDRKit/AppStoreFixture.swift", "AIDRKit/Sources/AIDRKit/ReadState.swift"]);

function* swiftFiles(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* swiftFiles(path);
    else if (name.endsWith(".swift")) yield path;
  }
}

test("launch-argument hooks sit inside #if DEBUG", () => {
  const bad = [];
  for (const dir of ["AIDR", "AIDRKit/Sources"]) {
    for (const path of swiftFiles(join(root, dir))) {
      const rel = path.slice(root.length + 1);
      if (SKIP.has(rel)) continue;
      const stack = []; // true when the #if condition is DEBUG
      readFileSync(path, "utf8").split("\n").forEach((line, i) => {
        const t = line.trim();
        if (t.startsWith("#if ")) stack.push(t === "#if DEBUG");
        else if (t === "#else") stack[stack.length - 1] = false;
        else if (t === "#endif") stack.pop();
        else if (!t.startsWith("//") && HOOK.test(line) && !stack.some(Boolean)) bad.push(`${rel}:${i + 1}: ${t}`);
      });
    }
  }
  assert.deepEqual(bad, [], "hook outside #if DEBUG");
});
