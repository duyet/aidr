import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { objectKey, parseRange, r2Bill, startPreview } from "./r2-preview.mjs";

test("a daily file stays inside the free tier and egress stays zero", () => {
  const bill = r2Bill({ gbMonth: 0.8, classA: 1, classB: 2 });
  assert.equal(bill.egress, 0);
  assert.equal(bill.storage, 0);
  assert.equal(bill.writes, 0);
  assert.equal(bill.reads, 0);
  const over = r2Bill({ gbMonth: 12, classA: 1_000_001, classB: 10_000_000 });
  assert.equal(over.storage, 0.03);
  assert.ok(Math.abs(over.writes - 0.0000045) < 1e-9);
  assert.equal(over.egress, 0);
});

test("byte ranges stay inside the file", () => {
  assert.equal(parseRange(undefined, 100), null);
  assert.deepEqual(parseRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.equal(parseRange("bytes=100-110", 100).unsatisfiable, true);
});

test("the object key is one cut of one day", () => {
  assert.equal(
    objectKey({ date: "2026-11-30", lang: "en", fmt: "16x9" }),
    "daily/2026-11-30/en-16x9.mp4"
  );
  assert.throws(() => objectKey({ date: "today", lang: "en", fmt: "16x9" }));
});

test("a local preview answers a range with that slice", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "aidr-preview-"));
  const file = path.join(dir, "cut.mp4");
  writeFileSync(file, Buffer.from("0123456789"));
  const preview = await startPreview(file);
  try {
    const full = await fetch(`${preview.url}video`);
    assert.equal(full.status, 200);
    assert.equal(await full.text(), "0123456789");
    const part = await fetch(`${preview.url}video`, {
      headers: { range: "bytes=2-5" },
    });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(await part.text(), "2345");
  } finally {
    await new Promise((resolve) => preview.server.close(resolve));
  }
});
