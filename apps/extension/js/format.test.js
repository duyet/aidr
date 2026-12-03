import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dayBefore,
  dayOgDateParts,
  formatDayHeading,
  shortTimeAgo,
  timeAgo,
} from "./format.js";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const ago = (seconds) => NOW / 1000 - seconds;

test("relative time steps minutes, hours, days and never reads 0 minutes", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  assert.equal(timeAgo(ago(5), "en"), "1m ago");
  assert.equal(timeAgo(ago(59 * 60), "en"), "59m ago");
  assert.equal(timeAgo(ago(3 * 3600), "en"), "3h ago");
  assert.equal(timeAgo(ago(2 * 86400), "en"), "2d ago");
  assert.equal(timeAgo(ago(5), "vi"), "1 phút trước");
  assert.equal(timeAgo(ago(3 * 3600), "vi"), "3 giờ trước");
  assert.equal(timeAgo(ago(2 * 86400), "vi"), "2 ngày trước");
});

test("a story stamped in the future reads as just now, not a negative age", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  assert.equal(timeAgo(ago(-600), "en"), "1m ago");
});

test("an epoch in milliseconds gives the same age as one in seconds", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  assert.equal(timeAgo(ago(7200) * 1000, "en"), timeAgo(ago(7200), "en"));
});

test("the short form drops the ago suffix in both languages", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  assert.equal(shortTimeAgo(ago(3 * 3600), "en"), "3h");
  assert.equal(shortTimeAgo(ago(3 * 3600), "vi"), "3 giờ");
});

test("the day before crosses month and year edges and rejects non-dates", () => {
  assert.equal(dayBefore("2026-12-04"), "2026-12-03");
  assert.equal(dayBefore("2026-12-01"), "2026-11-30");
  assert.equal(dayBefore("2027-01-01"), "2026-12-31");
  assert.equal(dayBefore("not-a-date"), "");
});

test("the day heading is the UTC date whatever the local zone is", () => {
  assert.equal(formatDayHeading("2026-12-04", "en"), "Friday, Dec 4, 2026");
  assert.match(formatDayHeading("2026-12-04", "vi"), /2026/);
  assert.equal(formatDayHeading("garbage", "en"), "garbage");
});

test("the day card parts follow the language and reject non-dates", () => {
  assert.deepEqual(dayOgDateParts("2026-12-04", "en"), {
    day: "04",
    weekday: "FRIDAY",
    monthYear: "DECEMBER 2026",
  });
  assert.equal(dayOgDateParts("2026-12-04", "vi")?.monthYear, "THÁNG 12 2026");
  assert.equal(dayOgDateParts("2026-13-45", "en"), null);
  assert.equal(dayOgDateParts("x", "en"), null);
});
