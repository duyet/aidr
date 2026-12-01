import { describe, expect, it } from "vitest";
import { rankMarks } from "./rank-marks";

describe("rankMarks", () => {
  it("stays quiet the first time a day is seen", () => {
    expect(rankMarks([], ["a", "b"]).size).toBe(0);
  });

  it("marks a story that was not in the list, and one that jumped into the top", () => {
    const marks = rankMarks(
      ["a", "b", "c", "d", "e", "f"],
      ["f", "a", "b", "g"]
    );
    expect(marks.get("g")).toBe("new");
    expect(marks.get("f")).toBe("up");
    expect(marks.has("a")).toBe(false);
  });
});
