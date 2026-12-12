import { describe, expect, it } from "vitest";
import {
  EN_SUMMARY_MAX_CHARS,
  VI_SUMMARY_MAX_CHARS,
} from "../../worker/summary-budget.js";
import cases from "./fixtures/summary-length-cases.json";
import {
  parseSummaryLength,
  pickSummary,
  SUMMARY_LENGTHS,
  SUMMARY_LIMITS,
  type SummaryLength,
  type SummaryVersions,
} from "./summary-length.js";

describe("pickSummary", () => {
  for (const c of cases.pick) {
    it(c.name, () => {
      expect(
        pickSummary(c.versions as SummaryVersions, c.wanted as SummaryLength)
      ).toEqual(c.expect);
    });
  }
});

describe("parseSummaryLength", () => {
  for (const c of cases.parse) {
    it(`reads ${JSON.stringify(c.input)} as ${c.expect}`, () => {
      expect(parseSummaryLength(c.input)).toBe(c.expect);
    });
  }
});

describe("SUMMARY_LIMITS", () => {
  it("short keeps the card caps, so one number has one home", () => {
    expect(SUMMARY_LIMITS.en.short.max).toBe(EN_SUMMARY_MAX_CHARS);
    expect(SUMMARY_LIMITS.vi.short.max).toBe(VI_SUMMARY_MAX_CHARS);
  });

  it("each target sits under its max and lengths grow in order", () => {
    for (const lang of ["en", "vi"] as const) {
      const limits = SUMMARY_LIMITS[lang];
      for (const length of SUMMARY_LENGTHS) {
        const { target, max } = limits[length];
        expect(target[0]).toBeLessThan(target[1]);
        expect(target[1]).toBeLessThanOrEqual(max);
      }
      expect(limits.very_short.max).toBeLessThan(limits.short.target[0]);
      expect(limits.short.max).toBeLessThan(limits.medium.target[0]);
    }
  });
});
