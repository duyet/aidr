import { describe, expect, it } from "vitest";
import { formatAsOf, formatCost, formatScore } from "./benchmark-format";

describe("benchmark formatting", () => {
  it("shows a score in its own unit", () => {
    expect(formatScore(71.234, "pct")).toBe("71.2%");
    expect(formatScore(1820.4, "elo")).toBe("1820");
    expect(formatScore(172.34, "index")).toBe("172.3");
  });

  it("reads minutes as hours once past an hour", () => {
    expect(formatScore(45, "minutes")).toBe("45 min");
    expect(formatScore(120, "minutes")).toBe("2h");
    expect(formatScore(1045, "minutes")).toBe("17h 25m");
  });

  it("keeps small costs readable and says what the cost is per", () => {
    expect(formatCost(0.004, "cost_per_task")).toBe("$0.004");
    expect(formatCost(2.5, "price_per_m")).toBe("$2.50/1M");
    expect(formatCost(1234, "cost_per_task")).toBe("$1,234");
  });

  it("writes the as-of day in the reader's language and keeps a bad one", () => {
    expect(formatAsOf("2026-04-23", "en")).toBe("Apr 23, 2026");
    expect(formatAsOf("not a date", "en")).toBe("not a date");
  });
});
