import { describe, expect, it } from "vitest";
import {
  currentOpenWeek,
  formatWeekRange,
  isOpenWeek,
  isoWeekOfDate,
  lastClosedWeek,
  parseWeek,
  shiftWeek,
  WEEKLY_FIRST_WEEK,
  weekDates,
  weekIssue,
} from "./week";

describe("ISO week keys", () => {
  it.each([
    ["2026-12-31", "2026-W53"],
    ["2027-01-01", "2026-W53"],
    ["2021-01-03", "2020-W53"],
    ["2021-01-04", "2021-W01"],
    ["2026-10-05", "2026-W41"],
    ["2026-10-11", "2026-W41"],
  ])("%s is in %s", (date, week) => {
    expect(isoWeekOfDate(date)).toBe(week);
  });

  it("lists Monday..Sunday, and rejects a W53 the year does not have", () => {
    expect(weekDates("2026-W41")).toEqual([
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08",
      "2026-10-09",
      "2026-10-10",
      "2026-10-11",
    ]);
    expect(weekDates("2025-W53")).toBeNull();
    expect(weekDates("2026-W53")?.[0]).toBe("2026-12-28");
  });

  it("shifts across the year edge", () => {
    expect(shiftWeek("2026-W53", 1)).toBe("2027-W01");
    expect(shiftWeek("2027-W01", -1)).toBe("2026-W53");
  });
});

describe("last closed week (audience zone)", () => {
  it("is the week that just ended once Monday starts in ICT, even while UTC is still Sunday", () => {
    expect(lastClosedWeek(Date.parse("2026-10-11T18:00:00Z"))).toBe("2026-W41");
    expect(lastClosedWeek(Date.parse("2026-10-11T16:59:00Z"))).toBe("2026-W40");
  });
});

describe("parseWeek", () => {
  const monday = Date.parse("2026-10-12T03:00:00Z");

  it("accepts closed weeks from the first issue on", () => {
    expect(parseWeek("2026-W41", monday)).toBe("2026-W41");
    expect(parseWeek(WEEKLY_FIRST_WEEK, monday)).toBe(WEEKLY_FIRST_WEEK);
    expect(parseWeek("2026-w41", monday)).toBe("2026-W41");
  });

  it("rejects the open week, future weeks, pre-launch weeks and junk", () => {
    expect(parseWeek("2026-W42", monday)).toBeNull();
    expect(parseWeek("2027-W01", monday)).toBeNull();
    expect(parseWeek("2026-W39", monday)).toBeNull();
    expect(parseWeek("2026-41", monday)).toBeNull();
    expect(parseWeek(undefined, monday)).toBeNull();
  });
});

describe("issue numbers", () => {
  it("count weeks from the first issue, so a rebuilt week keeps its number", () => {
    expect(weekIssue(WEEKLY_FIRST_WEEK)).toBe(1);
    expect(weekIssue("2026-W41")).toBe(2);
    expect(weekIssue("2026-W53")).toBe(14);
    expect(weekIssue("2027-W01")).toBe(15);
    expect(weekIssue("2026-W39")).toBeNull();
  });
});

describe("formatWeekRange", () => {
  it("prints one month once and spells a year-crossing range out", () => {
    expect(formatWeekRange("2026-10-05", "2026-10-11", "en")).toBe(
      "Oct 5 – 11, 2026"
    );
    expect(formatWeekRange("2026-12-28", "2027-01-03", "en")).toBe(
      "Dec 28, 2026 – Jan 3, 2027"
    );
    expect(formatWeekRange("2026-10-05", "2026-10-11", "vi")).toBe(
      "5 – 11 tháng 10, 2026"
    );
  });
});

describe("currentOpenWeek", () => {
  it("is the ISO week of today in the audience zone", () => {
    expect(currentOpenWeek(Date.parse("2026-11-11T05:00:00Z"))).toBe(
      "2026-W46"
    );
    expect(currentOpenWeek(Date.parse("2026-10-11T18:00:00Z"))).toBe(
      "2026-W42"
    );
  });

  it("is null before the first weekly issue", () => {
    expect(currentOpenWeek(Date.parse("2026-09-20T18:00:00Z"))).toBeNull();
  });

  it("is the same week on Sunday night ICT and false for the closed one", () => {
    expect(currentOpenWeek(Date.parse("2026-11-14T17:30:00Z"))).toBe(
      "2026-W46"
    );
    expect(isOpenWeek("2026-W45", Date.parse("2026-11-14T17:30:00Z"))).toBe(
      false
    );
    expect(isOpenWeek("2026-W46", Date.parse("2026-11-14T17:30:00Z"))).toBe(
      true
    );
  });
});
