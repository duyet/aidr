// The ledger exists so a repeated look is seen before it ships; these tests pin what counts as a repeat and that
// the ledger reads what build.mjs really writes.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { resolveLook } from "./look.mjs";
import { ledgerEntry, readLedger, repeats } from "./looks-ledger.mjs";

const day = (date, look, layouts = {}) =>
  ledgerEntry({ date, theme: look, layouts });

test("an entry keeps the look, the layout per story and the distinct scene types", () => {
  const e = day(
    "2026-12-01",
    { intro: "grid" },
    { 1: "split", 2: "full", 3: "split" }
  );
  assert.deepEqual(e.look, { intro: "grid" });
  assert.deepEqual(e.layouts, { 1: "split", 2: "full", 3: "split" });
  assert.deepEqual(e.scenes, ["full", "split"]);
});

test("a day that shares an axis, the transition pair or the scene order with the day before is a repeat", () => {
  const a = day(
    "2026-12-01",
    { intro: "grid", transition: "wipe", background: "paper" },
    { 1: "split", 2: "full" }
  );
  const b = day(
    "2026-12-02",
    { intro: "cover", transition: "wipe", background: "paper" },
    { 1: "split", 2: "full" }
  );
  assert.deepEqual(repeats([a, b]), [
    {
      date: "2026-12-02",
      prev: "2026-12-01",
      same: ["transition", "background", "transition+background", "layouts"],
    },
  ]);
});

test("two different days are not a repeat, and an accent pin alone never is", () => {
  const a = day(
    "2026-12-01",
    { intro: "grid", accent: "#fff" },
    { 1: "split" }
  );
  const b = day(
    "2026-12-02",
    { intro: "cover", accent: "#fff" },
    { 1: "full" }
  );
  assert.deepEqual(repeats([a, b]), []);
});

test("rotated days never repeat an axis, so the ledger over real resolveLook output is clean", () => {
  const script = { stories: [{ rank: 1, images: ["a.jpg"] }] };
  const ledger = [];
  for (let d = 1; d <= 60; d++) {
    const date = new Date(Date.UTC(2027, 0, d)).toISOString().slice(0, 10);
    const { notes, layouts, ...theme } = resolveLook(script, {
      date,
      stories: [],
    });
    ledger.push(ledgerEntry({ date, theme, layouts }));
  }
  assert.deepEqual(
    repeats(ledger).filter((r) => r.same.some((s) => s !== "layouts")),
    []
  );
});

test("readLedger reads each edition's timeline.json in date order and skips a day with none", () => {
  const dir = mkdtempSync(join(tmpdir(), "ledger-"));
  try {
    for (const [d, t] of [
      [
        "2026-12-02",
        { date: "2026-12-02", theme: { intro: "b" }, layouts: { 1: "full" } },
      ],
      [
        "2026-12-01",
        { date: "2026-12-01", theme: { intro: "a" }, layouts: { 1: "split" } },
      ],
    ]) {
      mkdirSync(join(dir, d));
      writeFileSync(join(dir, d, "timeline.json"), JSON.stringify(t));
    }
    mkdirSync(join(dir, "2026-12-03"));
    assert.deepEqual(
      readLedger(dir).map((e) => e.date),
      ["2026-12-01", "2026-12-02"]
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the committed editions read as a ledger", () => {
  assert.ok(readLedger().length >= 4);
});
