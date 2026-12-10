import assert from "node:assert/strict";
import { test } from "node:test";
import { homeDays, loadCursor } from "./home-days.js";

const day = (date, id = date) => ({ date, items: [{ id }] });
const dates = (days) => days.map((d) => d.date);
const feed = [day("2026-12-10"), day("2026-12-09"), day("2026-12-08")];

test("only the days-shown pref opens with the page", () => {
  assert.deepEqual(dates(homeDays(feed, [], 1)), ["2026-12-10"]);
  assert.deepEqual(dates(homeDays(feed, [], 7)), dates(feed));
});

test("a loaded day is added once and replaces the digest copy", () => {
  const fresh = day("2026-12-09", "fresh");
  const shown = homeDays(feed, [fresh], 1);
  assert.deepEqual(dates(shown), ["2026-12-10", "2026-12-09"]);
  assert.equal(shown[1].items[0].id, "fresh");
});

test("a refresh with a new day leaves no gap above the loaded days", () => {
  const refreshed = [day("2026-12-11"), ...feed];
  assert.deepEqual(dates(homeDays(refreshed, [day("2026-12-08")], 1)), [
    "2026-12-11",
    "2026-12-10",
    "2026-12-09",
    "2026-12-08",
  ]);
});

test("the cursor is the oldest shown day, or further back after empty days", () => {
  assert.equal(loadCursor(feed), "2026-12-08");
  assert.equal(loadCursor(feed, "2026-11-20"), "2026-11-20");
  assert.equal(loadCursor(feed, "2026-12-09"), "2026-12-08");
  assert.equal(loadCursor([{ date: "", items: [] }]), "");
});
