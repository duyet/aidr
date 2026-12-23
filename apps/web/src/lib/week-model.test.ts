import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("week-model", () => {
  it("imports nothing server-side, because WeeklyPaper ships it to the browser", () => {
    const src = readFileSync(
      new URL("./week-model.ts", import.meta.url),
      "utf8"
    );
    const imports = [...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect(imports).toEqual(["./plain-text", "./types"]);
  });
});
