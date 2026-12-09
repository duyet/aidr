import { DEFAULT_THEME, parseThemeId, THEME_IDS } from "@aidr/ui/themes";
import { describe, expect, it } from "vitest";
import { SKIN_BOOT_SCRIPT } from "./skin";

describe("parseThemeId", () => {
  it("keeps every known id", () => {
    for (const id of THEME_IDS) expect(parseThemeId(id)).toBe(id);
  });

  it("falls back to the default for anything else", () => {
    for (const value of [
      "",
      "  ",
      "Newspaper",
      "no-such-theme",
      null,
      undefined,
      7,
      {},
      [],
    ]) {
      expect(parseThemeId(value)).toBe(DEFAULT_THEME);
    }
  });
});

describe("the skin boot script", () => {
  /** Runs the shipped script string against a stub localStorage/document. */
  function run(read: () => string | null): Record<string, string> {
    const dataset: Record<string, string> = {};
    new Function("localStorage", "document", SKIN_BOOT_SCRIPT)(
      { getItem: read },
      { documentElement: { dataset } }
    );
    return dataset;
  }

  it("sets a non-default skin before paint", () => {
    expect(run(() => "newspaper")).toEqual({ skin: "newspaper" });
  });

  it("writes nothing for the default or a missing value", () => {
    expect(run(() => "aidr")).toEqual({});
    expect(run(() => null)).toEqual({});
  });

  it("does not throw when storage is blocked", () => {
    expect(() =>
      run(() => {
        throw new Error("blocked");
      })
    ).not.toThrow();
  });
});
