import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatRange,
  ictDate,
  isoWeekOf,
  lastClosedWeek,
  parseWeek,
} from "./week.mjs";

test("year-boundary dates use the ISO year, not the calendar year", () => {
  assert.equal(isoWeekOf("2026-12-31"), "2026-W53");
  assert.equal(isoWeekOf("2027-01-01"), "2026-W53");
  assert.equal(isoWeekOf("2027-01-04"), "2027-W01");
  assert.equal(isoWeekOf("2021-01-03"), "2020-W53");
  assert.equal(isoWeekOf("2021-01-04"), "2021-W01");
  assert.equal(isoWeekOf("2026-10-05"), "2026-W41");
});

test("a week runs Monday to Sunday and round-trips with isoWeekOf", () => {
  assert.deepEqual(parseWeek("2026-W41"), {
    year: 2026,
    n: 41,
    start: "2026-10-05",
    end: "2026-10-11",
  });
  assert.equal(parseWeek("2026-W53").end, "2027-01-03");
  assert.equal(parseWeek("2020-W53").end, "2021-01-03");
  for (const w of ["2026-W01", "2026-W41", "2026-W53", "2027-W01"])
    assert.equal(isoWeekOf(parseWeek(w).start), w);
});

test("rejects weeks the Worker would never have a key for", () => {
  assert.throws(() => parseWeek("2027-W53"));
  assert.throws(() => parseWeek("2026-41"));
  assert.throws(() => parseWeek("2026-W00"));
});

test("last closed week is judged by the Ho Chi Minh date, not UTC", () => {
  assert.equal(
    lastClosedWeek(new Date("2026-10-11T12:00:00+07:00")),
    "2026-W40"
  );
  assert.equal(ictDate(new Date("2026-10-11T17:30:00Z")), "2026-10-12");
  assert.equal(lastClosedWeek(new Date("2026-10-11T17:30:00Z")), "2026-W41");
  assert.equal(
    lastClosedWeek(new Date("2027-01-04T09:00:00+07:00")),
    "2026-W53"
  );
  assert.equal(
    lastClosedWeek(new Date("2027-01-03T09:00:00+07:00")),
    "2026-W52"
  );
});

test("date range label for the screen", () => {
  assert.equal(formatRange("2026-10-05", "2026-10-11"), "Oct 5–11, 2026");
  assert.equal(formatRange("2026-10-26", "2026-11-01"), "Oct 26 – Nov 1, 2026");
  assert.equal(
    formatRange("2026-12-28", "2027-01-03"),
    "Dec 28, 2026 – Jan 3, 2027"
  );
  assert.equal(
    formatRange("2026-10-05", "2026-10-11", "vi-VN"),
    "5–11/10/2026"
  );
});
