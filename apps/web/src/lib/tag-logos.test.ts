import { describe, expect, it } from "vitest";
import { ENTITIES } from "./tag-facets";
import { TAG_LOGOS, tagLogo } from "./tag-logos";

describe("tagLogo", () => {
  it("gives a curated lab its own mark", () => {
    expect(tagLogo("openai")).toMatch(/\/media\/providers\/openai-v\d+\.png$/);
  });

  it("resolves aliases and case to the same logo as the id", () => {
    expect(tagLogo("Open-AI")).toBe(tagLogo("openai"));
    expect(tagLogo("DeepMind")).toBe(tagLogo("google"));
    expect(tagLogo("aws")).toBe(tagLogo("amazon"));
  });

  it("gives a model or product its owner's logo", () => {
    expect(tagLogo("claude")).toBe(tagLogo("anthropic"));
    expect(tagLogo("claude-code")).toBe(tagLogo("anthropic"));
    expect(tagLogo("gemini")).toBe(tagLogo("google"));
  });

  it("falls back to the favicon of the official domain", () => {
    expect(tagLogo("cursor")).toContain("favicons?domain=cursor.com");
    expect(tagLogo("tsmc")).toContain("domain=tsmc.com");
  });

  it("gives unknown tags and people no logo", () => {
    expect(tagLogo("devtools")).toBeNull();
    expect(tagLogo("agent")).toBeNull();
    expect(tagLogo("sam-altman")).toBeNull();
    expect(tagLogo("")).toBeNull();
  });

  it("covers every non-person entity", () => {
    const missing = Object.entries(ENTITIES)
      .filter(([id, def]) => def.type !== "person" && !TAG_LOGOS[id])
      .map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it("serves only https URLs", () => {
    for (const url of Object.values(TAG_LOGOS))
      expect(url).toMatch(/^https:\/\//);
  });
});
