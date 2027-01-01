import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dayBefore,
  dayOgDateParts,
  formatDayHeading,
  formatViews,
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

test("view counts use the full phrase, then a short form from 10,000", () => {
  assert.equal(formatViews(0, "en"), null);
  assert.equal(formatViews(undefined, "vi"), null);
  assert.equal(formatViews(1.5, "en"), null);
  assert.deepEqual(formatViews(1, "en"), { shown: "1 view", label: "1 view" });
  assert.deepEqual(formatViews(1234, "en"), {
    shown: "1,234 views",
    label: "1,234 views",
  });
  assert.deepEqual(formatViews(1234, "vi"), {
    shown: "1.234 lượt xem",
    label: "1.234 lượt xem",
  });
  assert.deepEqual(formatViews(12345, "en"), {
    shown: "12.3K",
    label: "12,345 views",
  });
  assert.deepEqual(formatViews(12345, "vi"), {
    shown: "12,3 N",
    label: "12.345 lượt xem",
  });
  assert.equal(formatViews(10000, "en").shown, "10K");
  assert.equal(formatViews(10050, "en").shown, "10.1K");
  assert.deepEqual(formatViews(1_500_000, "en"), {
    shown: "1.5M",
    label: "1,500,000 views",
  });
  assert.equal(formatViews(1_500_000, "vi").shown, "1,5 Tr");
  assert.equal(formatViews(999_950, "en").shown, "1M");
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
