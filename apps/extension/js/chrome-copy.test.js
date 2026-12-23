import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const js = readFileSync(join(root, "js/newtab.js"), "utf8");

test("section tiles persist with a prefs-panel repaint so aria-pressed updates", () => {
  const panel = readFileSync(join(root, "js/settings-panel.js"), "utf8");
  assert.match(panel, /state\.sections\[key\] = !on;/);
  assert.match(
    panel,
    /state\.sections\[key\] = !on;[\s\S]*?await persist\(\);/
  );
});

test("preferences popover exposes close for Escape handling", () => {
  const panel = readFileSync(join(root, "js/settings-panel.js"), "utf8");
  assert.match(panel, /return \{ close \};/);
});

test("image view makes the covered AI;DR list inert, text view restores it", () => {
  const fn = js.match(/function applyDayCardView\(\) \{[\s\S]*?\n\}/)[0];
  for (const id of ["tldr-cols", "tldr-more"]) {
    assert.match(fn, new RegExp(`\\$\\("${id}"\\)`));
  }
  assert.match(fn, /toggleAttribute\("inert", open\)/);
  assert.match(fn, /removeAttribute\("aria-hidden"\)/);
  assert.doesNotMatch(fn, /day-card-switch/);
  assert.match(js, /dayCardImageOn = false;\s*applyDayCardView\(\);/);
});

test("density slider persists through onSaved so appearance re-applies live", () => {
  const panel = readFileSync(join(root, "js/settings-panel.js"), "utf8");
  assert.match(
    panel,
    /state\.density =\s*[^;]*;\s*await persist\(\{ repaint: false \}\);/
  );
  assert.match(panel, /onSaved\?\.\(saved\);\s*if \(repaint\) paint\(\);/);
  assert.match(js, /const refresh = async[\s\S]*?applyAppearance\(settings\);/);
});
