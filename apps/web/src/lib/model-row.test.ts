import { describe, expect, it } from "vitest";
import { benchmarkCatalog } from "./model-benchmarks";
import type { ModelRelease, ModelReleaseModel } from "./model-releases";
import { formatTask, leadModel, releaseFacts } from "./model-row";

const defs = benchmarkCatalog().benchmark_defs;

function model(over: Partial<ModelReleaseModel>): ModelReleaseModel {
  return {
    key: "hf:lab/m",
    name: "M",
    kind: "open-weight",
    released_at: 0,
    license: null,
    params: null,
    context_tokens: null,
    price_in_per_m: null,
    price_out_per_m: null,
    task: null,
    weights_url: null,
    api_url: null,
    source_url: null,
    announcement_url: null,
    announcement_image_url: null,
    description: null,
    reasoning: null,
    x_post_url: null,
    anyrouter_url: null,
    scores: [],
    benchmarks: [],
    ...over,
  };
}

function release(models: ModelReleaseModel[], family = "M"): ModelRelease {
  return {
    id: "x",
    family,
    org: "Lab",
    logo: null,
    date: "2026-12-11",
    released_at: 0,
    kind: "open-weight",
    upstream: true,
    flagship: false,
    accent_light: "#8a8a8a",
    accent_dark: "#9a9a9a",
    task_kind: null,
    importance: null,
    models,
    stories: [],
  };
}

const gpqa = {
  benchmark: "gpqa_diamond",
  source: "epoch" as const,
  value: 71.25,
  as_of: "2026-12-01",
  url: null,
  cost: null,
};

describe("listing row", () => {
  it("opens a scored model before the one named like the family", () => {
    const named = model({ key: "hf:lab/qwen4", name: "Qwen4" });
    const scored = model({ key: "hf:lab/qwen4-35b", scores: [gpqa] });
    expect(leadModel(release([named, scored], "Qwen4")).key).toBe(
      "hf:lab/qwen4-35b"
    );
  });

  it("leads with the top score, then the size range, and stops at three facts", () => {
    const facts = releaseFacts(
      release([
        model({
          key: "a",
          params: 8e9,
          scores: [gpqa],
          context_tokens: 131072,
        }),
        model({ key: "b", params: 35e9, task: "text-generation" }),
      ]),
      defs,
      "en"
    );
    expect(facts).toEqual([
      "GPQA Diamond 71.3%",
      "8B–35B params",
      "128K context",
    ]);
  });

  it("falls back to the task when a source states nothing else, in the reader's language", () => {
    expect(
      releaseFacts(release([model({ task: "text-to-audio" })]), defs, "en")
    ).toEqual(["text to audio"]);
    expect(
      releaseFacts(release([model({ params: 2.1e9 })]), defs, "vi")
    ).toEqual(["2.1B tham số"]);
  });

  it("reads a pipeline task as words, never a raw arrow", () => {
    expect(formatTask("text+image+file->text")).toBe(
      "text, image, file → text"
    );
    expect(
      releaseFacts(release([model({ task: "text+image->text" })]), defs, "en")
    ).toEqual(["text, image → text"]);
  });
});
