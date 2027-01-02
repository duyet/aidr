import { describe, expect, it } from "vitest";
import { modelSitemapUrls, paperSitemapUrls } from "./catalog-sitemap";
import type { ModelReleaseRow } from "./model-releases";
import { SITE_URL } from "./site";

const DAY_SEC = Date.parse("2026-12-20T05:00:00Z") / 1000;

function row(over: Partial<ModelReleaseRow>): ModelReleaseRow {
  return {
    key: "k",
    name: "k",
    family: "k",
    org: "Lab",
    org_avatar_url: null,
    released_at: DAY_SEC,
    weights_url: null,
    api_url: "https://openrouter.ai/k",
    license: null,
    params: null,
    context_tokens: null,
    price_in_per_m: null,
    price_out_per_m: null,
    task: null,
    source_url: null,
    announcement_url: null,
    announcement_image_url: null,
    description: null,
    reasoning: null,
    anyrouter_id: null,
    open_weights: null,
    base_model: null,
    flagship: 0,
    item_importance: null,
    story_id: null,
    story_title: null,
    story_title_vi: null,
    story_source_lang: null,
    story_published_at: null,
    story_importance: null,
    story_image_url: null,
    ...over,
  };
}

describe("modelSitemapUrls", () => {
  it("lists a model once, under the key its page names canonical, in both languages", () => {
    const urls = modelSitemapUrls(
      [
        row({
          key: "aa:openai/nova9max",
          name: "Nova 9 (Max)",
          family: "Nova 9",
          org: "OpenAI",
          description: "A chat model.",
        }),
        row({
          key: "aa:openai/nova9",
          name: "Nova 9",
          family: "Nova 9",
          org: "OpenAI",
          released_at: DAY_SEC - 3600,
        }),
      ],
      [],
      []
    );
    expect(urls.map((u) => u.loc)).toEqual([
      `${SITE_URL}/models/aa/openai/nova9?lang=vi`,
      `${SITE_URL}/models/aa/openai/nova9?lang=en`,
    ]);
    expect(urls[0].lastmod).toBe("2026-12-20");
  });

  it("lists the scored spelling, not the bare one, as the page does", () => {
    const urls = modelSitemapUrls(
      [
        row({ key: "epoch:lab/nova9", name: "Nova 9" }),
        // Another release date: the two rows are still one model, one page.
        row({
          key: "aa:lab/nova9max",
          name: "Nova 9 (Max)",
          released_at: DAY_SEC - 20 * 86_400,
        }),
      ],
      [{ release_id: "aa:lab/nova9max", benchmark: "not_a_benchmark" }],
      []
    );
    expect(urls.map((u) => u.loc)).toEqual([
      `${SITE_URL}/models/aa/lab/nova9max?lang=vi`,
      `${SITE_URL}/models/aa/lab/nova9max?lang=en`,
    ]);
  });

  it("leaves out a model whose page is thin", () => {
    expect(
      modelSitemapUrls([row({ name: "Nova 9", params: 7e9 })], [], [])
    ).toEqual([]);
  });

  it("lists only the benchmarks the catalog defines", () => {
    const urls = modelSitemapUrls(
      [],
      ["gpqa_diamond", "not_a_benchmark"].map((benchmark) => ({
        release_id: "k",
        benchmark,
      })),
      []
    );
    expect(urls.map((u) => u.loc)).toEqual([
      `${SITE_URL}/models/benchmarks/gpqa_diamond?lang=vi`,
      `${SITE_URL}/models/benchmarks/gpqa_diamond?lang=en`,
    ]);
  });
});

describe("paperSitemapUrls", () => {
  it("lists each paper day and each paper page, and skips malformed rows", () => {
    const urls = paperSitemapUrls(
      [
        { date: "2026-12-31", updated_at: null },
        { date: "31/12", updated_at: null },
      ],
      [
        { paper_id: "2612.45408", day: "2026-12-30" },
        { paper_id: "../x", day: "2026-12-30" },
      ]
    );
    expect(urls.map((u) => [u.loc, u.lastmod])).toEqual([
      [`${SITE_URL}/papers/2026-12-31?lang=vi`, "2026-12-31"],
      [`${SITE_URL}/papers/2026-12-31?lang=en`, "2026-12-31"],
      [`${SITE_URL}/papers/p/2612.45408?lang=vi`, "2026-12-30"],
      [`${SITE_URL}/papers/p/2612.45408?lang=en`, "2026-12-30"],
    ]);
  });
});
