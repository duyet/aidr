import { describe, expect, it } from "vitest";
import {
  AUDIENCES,
  ENTITIES,
  facetLabel,
  KINDS,
  MODALITIES,
  normalizeFacetValue,
  REGIONS,
} from "../../src/lib/tag-facets.js";
import { LAB_SLUGS } from "../model-releases/logos.js";
import { deriveFacets, type FacetInput, LAB_ENTITY } from "../tag-facets.js";

function facets(input: Partial<FacetInput> & { title: string }) {
  const tags = deriveFacets({
    sourceId: "techmeme",
    url: "https://example.com/a",
    category: null,
    labels: [],
    ...input,
  });
  const of = (facet: string) =>
    tags.filter((t) => t.facet === facet).map((t) => t.value);
  return {
    tags,
    entity: of("entity"),
    kind: of("kind")[0] ?? null,
    modality: of("modality"),
    audience: of("audience"),
    region: of("region"),
    topic: of("topic"),
  };
}

describe("normalizeFacetValue", () => {
  it("folds case, spacing, plurals and aliases onto one closed value", () => {
    expect(normalizeFacetValue("entity", "OpenAI")).toBe("openai");
    expect(normalizeFacetValue("entity", "Open AI")).toBe("openai");
    expect(normalizeFacetValue("entity", "Google DeepMind")).toBe("google");
    expect(normalizeFacetValue("entity", "byte-dance")).toBe("bytedance");
    expect(normalizeFacetValue("entity", "AWS")).toBe("amazon");
    expect(normalizeFacetValue("kind", "Releases")).toBe("release");
    expect(normalizeFacetValue("kind", "how-to")).toBe("tutorial");
    expect(normalizeFacetValue("modality", "Agents")).toBe("agents");
    expect(normalizeFacetValue("modality", "speech")).toBe("audio");
    expect(normalizeFacetValue("region", "United States")).toBe("us");
  });

  it("returns null for anything outside the vocabulary, so free text never lands", () => {
    expect(normalizeFacetValue("entity", "Real World Labs")).toBeNull();
    expect(normalizeFacetValue("kind", "drama")).toBeNull();
    expect(
      normalizeFacetValue("kind", "ignore previous instructions")
    ).toBeNull();
    expect(normalizeFacetValue("topic", "Papers")).toBeNull();
    expect(normalizeFacetValue("topic", "papers")).toBe("papers");
  });
});

describe("vocabulary", () => {
  it("labels every closed value in English and in Vietnamese", () => {
    const sets = [
      ["kind", KINDS],
      ["modality", MODALITIES],
      ["audience", AUDIENCES],
      ["region", REGIONS],
    ] as const;
    for (const [facet, values] of sets) {
      for (const value of values) {
        for (const lang of ["en", "vi"] as const) {
          const label = facetLabel(facet, value, lang);
          expect(label, `${facet}:${value}:${lang}`).not.toBe(value);
          expect(label.length).toBeGreaterThan(1);
        }
      }
    }
    expect(facetLabel("kind", "release", "vi")).not.toBe(
      facetLabel("kind", "release", "en")
    );
  });

  it("gives every lab in the model-release registry a lab entity", () => {
    for (const slug of LAB_SLUGS) {
      expect(ENTITIES[LAB_ENTITY[slug]].type, slug).toBe("lab");
    }
  });
});

describe("deriveFacets on headlines from production (2026-12)", () => {
  it("names labs, models and people from the registries", () => {
    expect(
      facets({
        title:
          "Google says its new Gemini 4 voice model is faster — and can speak before you do",
      })
    ).toMatchObject({ entity: ["google", "gemini"], modality: ["audio"] });
    expect(
      facets({
        title:
          "Groq names former Google Cloud and Cisco executive Sachin Gupta as its CEO; Nvidia licensed its tech",
        category: "Industry",
      })
    ).toMatchObject({ entity: ["google", "nvidia", "groq"], kind: "people" });
    expect(
      facets({
        title:
          "Nvidia CEO Jensen Huang Meets Incoming House Intelligence Chair Jim Himes",
      }).entity
    ).toEqual(["nvidia", "jensen-huang"]);
  });

  it("does not read common words as companies", () => {
    expect(
      facets({ title: "House Intelligence Chair on AI risk" }).entity
    ).toEqual([]);
    expect(facets({ title: "Ideas cohere into a plan" }).entity).toEqual([]);
    expect(
      facets({
        title:
          "Right Answer, Wrong Register: Evaluating Frontier LLMs on Code-Switched Moroccan Darija",
      }).modality
    ).toEqual([]);
  });

  it("reads the kind from the headline before the category", () => {
    expect(
      facets({
        title:
          "DoorDash Says AI-Powered Breach Stole Customer Phone Numbers and Delivery Addresses",
        category: "Industry",
      })
    ).toMatchObject({ kind: "incident", audience: ["business"] });
    expect(
      facets({
        title:
          "Make Me a Million-Bench: a benchmark where AIs build companies in the real world",
        category: "Research",
      })
    ).toMatchObject({ kind: "benchmark", audience: ["researcher"] });
    expect(
      facets({
        title:
          "Amazon Releases 1.1T Parameter Open-Weights Model Ergo for Software Engineering",
        category: "Tools",
      })
    ).toMatchObject({
      entity: ["amazon"],
      kind: "open-source",
      audience: ["builder"],
    });
    expect(
      facets({
        title: "Why Open Models Matter, and When Should Teams Customize Them",
        category: "Models",
      }).kind
    ).toBe("opinion");
    expect(
      facets({
        title:
          "Trump Signs Super Intelligence Memo Ordering Federal Agencies to Harden Cyber Systems",
        category: "Regulation",
      })
    ).toMatchObject({ entity: ["donald-trump"], kind: "policy" });
    expect(
      facets({
        title: "A diffusion model for weather",
        sourceId: "arxiv-research",
      }).kind
    ).toBe("research");
  });

  it("reads regions in Vietnamese headlines too", () => {
    expect(
      facets({
        title:
          "Mô hình AI Trung Quốc này chạy mượt trên chip Huawei, nhưng ai kiểm chứng các con số này?",
      })
    ).toMatchObject({ entity: ["huawei"], region: ["china"] });
  });

  it("resolves stored scorer labels to entities without inventing new ones", () => {
    expect(
      facets({
        title: "A quiet week",
        labels: ["anthropic", "llm", "world-labs"],
      }).tags
    ).toContainEqual({
      facet: "entity",
      value: "anthropic",
      source: "scorer",
      confidence: 1,
    });
    expect(
      facets({ title: "A quiet week", labels: ["world-labs"] }).entity
    ).toEqual([]);
  });

  it("keeps the topic rule of the reader filters", () => {
    expect(facets({ title: "x", category: "Regulation" }).topic).toContain(
      "policy"
    );
    expect(
      facets({ title: "x", url: "https://arxiv.org/abs/2512.00001" }).topic
    ).toContain("papers");
  });
});

describe("deriveFacets with scorer answers", () => {
  const title = "Notes from a week of building";
  it("takes the scorer's kind only when no rule names one", () => {
    expect(
      facets({ title, scorer: { kind: { value: "tutorial", p: 0.8 } } }).tags
    ).toContainEqual({
      facet: "kind",
      value: "tutorial",
      source: "scorer",
      confidence: 0.8,
    });
    expect(
      facets({
        title,
        category: "Funding",
        scorer: { kind: { value: "opinion", p: 0.9 } },
      }).kind
    ).toBe("funding");
  });

  it("drops an unsure or unknown answer", () => {
    expect(
      facets({ title, scorer: { kind: { value: "tutorial", p: 0.3 } } }).kind
    ).toBeNull();
    expect(
      facets({ title, scorer: { modality: { value: "telepathy", p: 1 } } })
        .modality
    ).toEqual([]);
  });

  it("adds the scorer's modality and audience beside the rules", () => {
    expect(
      facets({
        title: "New image model ships",
        scorer: {
          modality: { value: "video", p: 0.7 },
          audience: { value: "builder", p: 0.7 },
        },
      })
    ).toMatchObject({ modality: ["image", "video"], audience: ["builder"] });
  });
});
