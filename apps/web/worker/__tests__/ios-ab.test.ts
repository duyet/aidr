import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IOS_AB_TESTS } from "../../src/lib/ab.js";

const swift = readFileSync(
  new URL("../../../ios/AIDRKit/Sources/AIDRKit/ABTest.swift", import.meta.url),
  "utf8"
);

describe("iPhone design tests", () => {
  it("names the same tests as the app (defect: the app's counts are dropped)", () => {
    const names = [...swift.matchAll(/^ {2}case \w+ = "(ios_\w+)"$/gm)].map(
      (m) => m[1]
    );
    expect(names).toEqual(Object.keys(IOS_AB_TESTS));
  });
});
