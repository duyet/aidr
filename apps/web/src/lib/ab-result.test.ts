import { describe, expect, it } from "vitest";
import { abVerdict } from "./ab-result";

describe("abVerdict", () => {
  it("names no winner before both versions have their half, however large the gap", () => {
    expect(
      abVerdict({ seen: 1000, goal: 10 }, { seen: 999, goal: 500 }, 2000)
    ).toBe("collecting");
  });

  it("names the better version once the gap clears 95%", () => {
    const low = { seen: 1300, goal: 325 };
    const high = { seen: 1300, goal: 390 };
    expect(abVerdict(low, high, 2500)).toBe("b");
    expect(abVerdict(high, low, 2500)).toBe("a");
  });

  it("calls a small gap no difference, and survives zero goals", () => {
    expect(
      abVerdict({ seen: 1300, goal: 325 }, { seen: 1300, goal: 335 }, 2500)
    ).toBe("same");
    expect(
      abVerdict({ seen: 1300, goal: 0 }, { seen: 1300, goal: 0 }, 2500)
    ).toBe("same");
  });
});
