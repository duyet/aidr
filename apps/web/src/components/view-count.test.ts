import { describe, expect, it } from "vitest";
import { formatViewCount } from "./view-count";

describe("formatViewCount", () => {
  it("says nothing when the count is missing or zero", () => {
    for (const n of [
      undefined,
      null,
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(formatViewCount(n, "en")).toBeNull();
      expect(formatViewCount(n, "vi")).toBeNull();
    }
  });

  it("uses the grouped phrase under 10,000", () => {
    expect(formatViewCount(1, "en")).toEqual({
      label: "1 view",
      shown: "1 view",
      short: "1",
    });
    expect(formatViewCount(1234, "en")).toEqual({
      label: "1,234 views",
      shown: "1,234 views",
      short: "1,234",
    });
    expect(formatViewCount(1, "vi")).toEqual({
      label: "1 lượt xem",
      shown: "1 lượt xem",
      short: "1",
    });
    expect(formatViewCount(1234, "vi")).toEqual({
      label: "1.234 lượt xem",
      shown: "1.234 lượt xem",
      short: "1.234",
    });
  });

  it("shortens from 10,000 and drops a trailing zero", () => {
    expect(formatViewCount(10000, "en")).toEqual({
      label: "10,000 views",
      shown: "10K",
      short: "10K",
    });
    expect(formatViewCount(12300, "en")).toEqual({
      label: "12,300 views",
      shown: "12.3K",
      short: "12.3K",
    });
    expect(formatViewCount(12300, "vi")).toEqual({
      label: "12.300 lượt xem",
      shown: "12,3 N",
      short: "12,3 N",
    });
    expect(formatViewCount(12000, "vi")).toEqual({
      label: "12.000 lượt xem",
      shown: "12 N",
      short: "12 N",
    });
  });
});
