import { describe, expect, it } from "vitest";
import { modelKeyFromPath, modelPath } from "./model-path";

describe("model detail path", () => {
  it("turns every key shape into a slash path and back", () => {
    for (const key of [
      "hf:qwen/qwen4-35b-a3b",
      "openrouter:openai/gpt-6.3-astra",
      "epoch:meta/museember11",
      "hf:black-forest-labs/flung-8b",
      "hf:org/model.v2+fp8",
    ]) {
      const path = modelPath(key);
      expect(path).not.toContain(":");
      expect(path).not.toContain("%");
      expect(modelKeyFromPath(path.slice("/models/".length))).toBe(key);
    }
  });

  it("refuses a path that is not a model key", () => {
    for (const splat of [
      "benchmarks/gpqa",
      "hf/qwen",
      "hf/a/b/c",
      "HF/Qwen/Qwen4",
      "hf/a b/c",
      "hf/../x",
      "",
    ]) {
      expect(modelKeyFromPath(splat), splat).toBeNull();
    }
  });
});
