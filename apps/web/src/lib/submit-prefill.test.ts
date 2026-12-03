import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { submitPrefillUrl, validateSubmitSearch } from "./submit-prefill";

const here = dirname(fileURLToPath(import.meta.url));

describe("submit ?url= prefill", () => {
  it("keeps http and https links", () => {
    expect(submitPrefillUrl("https://example.com/a?b=1")).toBe(
      "https://example.com/a?b=1"
    );
    expect(submitPrefillUrl("http://example.com")).toBe("http://example.com");
  });

  it("ignores other schemes, junk and non-strings", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "ftp://example.com",
      "example.com",
      "",
      "   ",
      42,
      undefined,
      `https://example.com/${"a".repeat(2100)}`,
    ]) {
      expect(submitPrefillUrl(bad)).toBeUndefined();
    }
  });

  it("builds the search object only when the link is valid", () => {
    expect(validateSubmitSearch({ url: "https://example.com" })).toEqual({
      url: "https://example.com",
    });
    expect(validateSubmitSearch({ url: "javascript:1" })).toEqual({});
  });

  it("is wired through /submit, /contribute/new and the form", () => {
    const src = (p: string) => readFileSync(join(here, p), "utf8");
    expect(src("../routes/submit.tsx")).toContain("validateSearch");
    expect(src("../routes/contribute.new.tsx")).toContain("initialUrl={url}");
    expect(src("../components/submit/SubmitForm.tsx")).toContain(
      'useState(initialUrl ?? "")'
    );
  });
});
