import { describe, expect, it } from "vitest";
import {
  AUDIENCE_TIMEZONE,
  AUDIENCE_UTC_OFFSET,
  AUDIENCE_UTC_OFFSET_SEC,
  localCalendarDate,
} from "../../worker/time.js";
import { looksVietnamese as tldrLooksVietnamese } from "../../worker/tldr-lang.js";
import { looksVietnamese } from "./display-title";

describe("audience offset", () => {
  it("matches the Intl calendar date for the audience timezone", () => {
    const instant = Date.UTC(2026, 7, 17, 17, 30, 0);
    const shifted = new Date(instant + AUDIENCE_UTC_OFFSET_SEC * 1000);
    expect(shifted.toISOString().slice(0, 10)).toBe(
      localCalendarDate(instant, AUDIENCE_TIMEZONE)
    );
    expect(Date.parse(`2026-08-18T00:00:00${AUDIENCE_UTC_OFFSET}`)).toBe(
      Date.UTC(2026, 7, 17, 17, 0, 0)
    );
  });
});

describe("looksVietnamese", () => {
  it("is one function for the worker and the site", () => {
    expect(tldrLooksVietnamese).toBe(looksVietnamese);
  });
});
