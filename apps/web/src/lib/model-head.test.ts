import { describe, expect, it } from "vitest";
import type { ModelDetail } from "./model-detail";
import { modelHeadDescription, modelHeadTitle } from "./model-head";

function detail(scores: unknown[], stories: unknown[] = []): ModelDetail {
  return {
    model: {
      name: "Nova 9",
      kind: "open-weight",
      params: 7e9,
      context_tokens: 128_000,
      price_in_per_m: null,
      price_out_per_m: null,
      license: null,
      scores,
    },
    release: { org: "Lab", date: "2026-12-20", stories },
    benchmark_defs: [
      {
        id: "gpqa_diamond",
        label: "GPQA Diamond",
        unit: "percent",
        leaderboard: true,
      },
    ],
  } as unknown as ModelDetail;
}

describe("model page title and description", () => {
  it("does not promise benchmarks or stories the page does not have", () => {
    for (const lang of ["en", "vi"] as const) {
      const text = `${modelHeadTitle(detail([]), lang)} ${modelHeadDescription(detail([]), lang)}`;
      expect(text).toContain("Nova 9");
      expect(text).toContain("7B");
      expect(text).not.toMatch(/benchmark|stor(y|ies)|tin liên quan/i);
    }
  });

  it("names a score and counts the stories when the page has them", () => {
    const full = detail([{ benchmark: "gpqa_diamond", value: 71.5 }], [{}, {}]);
    expect(modelHeadTitle(full, "en")).toContain("benchmarks");
    const text = modelHeadDescription(full, "en");
    expect(text).toContain("GPQA Diamond 71.5");
    expect(text).toContain("2 related stories");
  });
});
