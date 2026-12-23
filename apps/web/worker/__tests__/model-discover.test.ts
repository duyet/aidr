import { describe, expect, it } from "vitest";
import { mergeDiscovered, unseenModels } from "../model-releases/discover.js";
import type { ModelReleaseFacts } from "../model-releases/facts.js";
import {
  anyRouterReleaseFacts,
  openRouterReleaseFacts,
} from "../model-releases/facts.js";

function facts(
  over: Partial<ModelReleaseFacts> &
    Pick<ModelReleaseFacts, "key" | "name" | "org">
): ModelReleaseFacts {
  return {
    releasedAt: 1_700_000_000,
    weightsUrl: null,
    apiUrl: null,
    license: null,
    params: null,
    contextTokens: null,
    priceInPerM: null,
    priceOutPerM: null,
    task: null,
    paperIds: [],
    benchmarks: [],
    sourceUrl: null,
    openWeights: null,
    baseModel: null,
    notable: false,
    description: null,
    reasoning: null,
    ...over,
  };
}

describe("mergeDiscovered", () => {
  it("keeps a description and a reasoning level from the listing that states them", () => {
    const merged = mergeDiscovered([
      [
        facts({
          key: "hf:openai/gpt",
          name: "GPT-6.3 Astra",
          org: "OpenAI",
        }),
      ],
      [
        facts({
          key: "openrouter:openai/gpt",
          name: "GPT-6.3 Astra (High)",
          org: "OpenAI",
          description: "A listing description that is long enough to keep.",
          reasoning: "high",
        }),
      ],
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      key: "hf:openai/gpt",
      description: "A listing description that is long enough to keep.",
      reasoning: "high",
    });
  });

  it("keeps one row when OpenRouter and AnyRouter name the same model", () => {
    const merged = mergeDiscovered([
      [
        facts({
          key: "openrouter:openai/gpt-6.3-astra",
          name: "GPT-6.3 Astra",
          org: "OpenAI",
          releasedAt: 200,
          priceInPerM: 1,
        }),
      ],
      [
        facts({
          key: "anyrouter:openai/gpt-6.3-astra",
          name: "GPT-6.3 Astra (High)",
          org: "OpenAI",
          releasedAt: 100,
          priceOutPerM: 2,
        }),
      ],
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.key).toBe("openrouter:openai/gpt-6.3-astra");
    expect(merged[0]?.name).toBe("GPT-6.3 Astra");
    expect(merged[0]?.releasedAt).toBe(100);
    expect(merged[0]?.priceInPerM).toBe(1);
    expect(merged[0]?.priceOutPerM).toBe(2);
  });
});

describe("unseenModels", () => {
  const now = 1_800_000_000;

  it("drops a model the database already names, and one older than the window", () => {
    const recent = facts({
      key: "anyrouter:lab/new",
      name: "New Model",
      org: "Lab",
      releasedAt: now - 86_400,
    });
    const known = facts({
      key: "openrouter:openai/gpt-6.3-astra-high",
      name: "GPT-6.3 Astra (High)",
      org: "OpenAI",
      releasedAt: now - 86_400,
    });
    const old = facts({
      key: "anyrouter:lab/old",
      name: "Old Model",
      org: "Lab",
      releasedAt: now - 40 * 86_400,
    });
    expect(
      unseenModels(
        [recent, known, old],
        [
          {
            key: "openrouter:openai/gpt-6.3-astra",
            org: "OpenAI",
            name: "GPT-6.3 Astra",
          },
        ],
        now
      ).map((row) => row.key)
    ).toEqual(["anyrouter:lab/new"]);
  });
});

describe("unseenModels with a plus model", () => {
  it("discovers Command A+ when only Command A is stored", () => {
    const now = 1_800_000_000;
    const plus = facts({
      key: "anyrouter:cohere/command-a-plus",
      name: "Command A+",
      org: "cohere",
      releasedAt: now - 86_400,
    });
    expect(
      unseenModels(
        [plus],
        [
          {
            key: "openrouter:cohere/command-a",
            org: "Cohere",
            name: "Command A",
          },
        ],
        now
      )
    ).toEqual([plus]);
  });
});

describe("catalog facts", () => {
  const entry = {
    id: "openai/gpt-6.3-astra",
    name: "OpenAI: GPT-6.3 Astra",
    created: 1_700_000_000,
    context_length: 128_000,
    pricing: { prompt: "0.000001", completion: "0.000002" },
  };

  it("reads an OpenRouter entry and an AnyRouter-only entry under different keys", () => {
    expect(openRouterReleaseFacts(entry)?.key).toBe(
      "openrouter:openai/gpt-6.3-astra"
    );
    expect(anyRouterReleaseFacts(entry)?.key).toBe(
      "anyrouter:openai/gpt-6.3-astra"
    );
    expect(anyRouterReleaseFacts(entry)?.name).toBe("GPT-6.3 Astra");
  });

  it("reads OpenRouter's price and leaves AnyRouter's out", () => {
    expect(openRouterReleaseFacts(entry)).toMatchObject({
      priceInPerM: 1,
      priceOutPerM: 2,
    });
    // AnyRouter states 1.6 per 1M tokens in the field OpenRouter uses for a
    // price per token. Read the same way, it became $1,600,000.
    const listed = { ...entry, pricing: { prompt: "1.6", completion: "6.2" } };
    expect(anyRouterReleaseFacts(listed)).toMatchObject({
      priceInPerM: null,
      priceOutPerM: null,
    });
  });

  it("links an AnyRouter entry to AnyRouter even when its Hugging Face repo is known", () => {
    const hf = {
      ...entry,
      id: "Qwen/Qwen4-35B-A3B",
      name: "Qwen: Qwen4-35B-A3B",
      hugging_face_id: "Qwen/Qwen4-35B-A3B",
    };
    expect(anyRouterReleaseFacts(hf)?.key).toBe("hf:qwen/qwen4-35b-a3b");
    expect(anyRouterReleaseFacts(hf)?.apiUrl).toBe(
      "https://anyrouter.dev/models/Qwen/Qwen4-35B-A3B"
    );
  });

  it.each([
    ["minimax/minimax-latest", true],
    ["openai/codex-mini-latest", undefined],
    ["vendor/newest", true],
    ["arena/arena-auto", null],
    ["anyrouter/coding", undefined],
    ["openrouter/fusion", undefined],
  ])("reads no release from the alias or router %s", (id, alias) => {
    expect(anyRouterReleaseFacts({ ...entry, id, alias })).toBeNull();
  });
});
