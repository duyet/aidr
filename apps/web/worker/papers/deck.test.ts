import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Deck, TermId } from "../../src/lib/paper-deck";
import { callAnyrouter } from "../llm/call.js";
import type { Env } from "../types";
import {
  type DeckInput,
  deckStrings,
  deckVoiceIssues,
  pickSections,
  translatedRawDeck,
  vietnameseDraftIssues,
  writeEnglishDeck,
} from "./deck";

vi.mock("../llm/call.js", () => ({ callAnyrouter: vi.fn() }));
const call = vi.mocked(callAnyrouter);

const EN: Deck = {
  version: 1,
  lang: "en",
  groundedOn: ["hf"],
  slides: [
    {
      section: "method",
      kicker: "The method",
      title: "Mask, then predict",
      lede: [
        { text: "The model hides " },
        { text: "tokens", term: "token" as TermId },
      ],
      visual: {
        kind: "grid",
        cols: 2,
        cells: ["on", "off"],
        legend: [
          { state: "off", label: "Hidden" },
          { state: "on", label: "Kept" },
        ],
      },
      idea: [{ text: "Hide, then guess." }],
      takeaway: { kind: "use", text: [{ text: "Mask your own data." }] },
    },
  ],
  glossary: [
    {
      id: "token" as TermId,
      term: "token",
      short: "A unit of input.",
      inPaper: "A patch.",
      visual: null,
      slide: 1,
    },
  ],
};

describe("Vietnamese translation map", () => {
  it("offers only prose to translate, never identifiers or cells", () => {
    const keys = Object.keys(deckStrings(translatedRawDeck(EN, {}).raw));
    expect(keys).toContain("slides.0.visual.legend.0.label");
    expect(keys).toContain("glossary.0.short");
    expect(
      keys.some((k) => /section|kind|tone|state|cells|\.id$/.test(k))
    ).toBe(false);
  });

  it("keeps the English skeleton whatever the model returns", () => {
    const strings = Object.fromEntries(
      Object.entries(deckStrings(translatedRawDeck(EN, {}).raw)).map(
        ([k, v]) => [k, `VI ${v}`]
      )
    );
    const { raw, missing } = translatedRawDeck(EN, {
      strings,
      marks: { token: ["VI tokens"] },
    });
    const deck = raw as {
      slides: {
        section: string;
        visual: { cells: string[]; legend: { state: string; label: string }[] };
      }[];
      glossary: { marks: string[] }[];
    };
    expect(missing).toEqual([]);
    expect(deck.slides[0].section).toBe("method");
    expect(deck.slides[0].visual.cells).toEqual(["on", "off"]);
    expect(deck.slides[0].visual.legend[0]).toEqual({
      state: "off",
      label: "VI Hidden",
    });
    expect(deck.glossary[0].marks).toEqual(["VI tokens"]);
  });

  it("names every string the model left out", () => {
    expect(translatedRawDeck(EN, { strings: {} }).missing).toContain(
      "slides.0.title"
    );
  });
});

describe("Vietnamese deck checks", () => {
  const withLegend = (deck: Deck, labels: [string, string]): Deck => {
    const out = structuredClone(deck);
    const visual = out.slides[0].visual;
    if (visual.kind === "grid") {
      visual.legend[0].label = labels[0];
      visual.legend[1].label = labels[1];
    }
    return out;
  };

  it("checks diagram labels too, so a house English term translated in a legend is caught", () => {
    const en = withLegend(EN, ["Hidden tokens", "Kept"]);
    const vi = withLegend({ ...EN, lang: "vi" }, ["Các mã bị ẩn", "Kept"]);
    const issues = vietnameseDraftIssues(en, vi, []);
    expect(
      issues.some((i) => i.startsWith("slides.0.visual.legend.0.label keep:"))
    ).toBe(true);
    // A label kept in English is a name, not an untranslated headline.
    expect(issues.some((i) => i.includes("legend.1.label"))).toBe(false);
  });

  it("rejects first person, links and emoji in either language", () => {
    const en = structuredClone(EN);
    en.slides[0].idea = [{ text: "We hide, then guess." }];
    en.slides[0].takeaway.text = [{ text: "See https://example.com 🚀" }];
    expect(deckVoiceIssues(en)).toEqual([
      "slide 1 idea is in the first person; write about the authors",
      "slide 1 takeaway has a URL",
      "slide 1 takeaway has an emoji",
    ]);
    const vi: Deck = { ...structuredClone(EN), lang: "vi" };
    vi.slides[0].idea = [{ text: "Chúng tôi che rồi đoán." }];
    expect(deckVoiceIssues(vi)).toEqual([
      "slide 1 idea is in the first person; write about the authors",
    ]);
    expect(deckVoiceIssues(EN)).toEqual([]);
  });
});

describe("full-text section selection", () => {
  it("keeps the conclusion and drops what follows it, such as appendix sections", () => {
    const parts = pickSections([
      { heading: "Introduction", text: "Why." },
      { heading: "Method", text: "How." },
      { heading: "Conclusion", text: "So." },
      { heading: "Measurement Protocols", text: "Appendix detail." },
    ]);
    expect(parts.limits).toContain("So.");
    expect(Object.values(parts).join(" ")).not.toContain("Appendix detail");
  });
});

describe("deck attempts", () => {
  const input: DeckInput = {
    title: "T",
    abstract: "A",
    hf: null,
    pwc: null,
    x: null,
    fulltext: null,
  };
  const env = {
    ANYROUTER_PAPER_DECK_MODEL: "free/model,paid/model",
  } as unknown as Env;
  const answer = (content: string, model: string) => ({
    content,
    model,
    tokens: 0,
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: null,
    costUsd: null,
  });

  beforeEach(() => call.mockReset());

  it("retries a rejected deck on the next model, so a free model cannot use up both attempts", async () => {
    call.mockResolvedValue(answer("{}", "free/model"));
    const run = await writeEnglishDeck(env, input);
    expect(run.deck).toBeNull();
    expect(call.mock.calls.map((c) => c[2]?.modelSpec)).toEqual([
      "free/model,paid/model",
      "paid/model",
    ]);
  });

  it("rewrites only the fields that are too long, so the retry cannot break fields that passed", async () => {
    const terms = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta"];
    const visuals = [
      {
        kind: "compare",
        left: { label: "Before", text: "Old way", tone: "bad" },
        right: { label: "After", text: "New way", tone: "good" },
      },
      { kind: "flow", stages: [[{ label: "Read" }], [{ label: "Write" }]] },
      {
        kind: "rows",
        rows: [
          { tag: "Data", text: "Plain", tone: "plain" },
          { tag: "Cost", text: "Low", tone: "good" },
        ],
      },
    ];
    const sections = ["big-picture", "problem", "method", "result", "use"];
    const raw = {
      slides: sections.map((section, i) => ({
        section,
        visual: visuals[i % 3],
        kicker: "The point",
        title: "A short title",
        lede: `The deck names ${terms.join(", ")}.`,
        idea: i === 0 ? "A long idea ".repeat(12).trim() : "A short idea.",
        takeaway: { kind: "matters", text: "It matters." },
      })),
      glossary: terms.map((name) => ({
        id: name,
        term: name,
        short: "A short definition.",
        inPaper: "How the paper uses it.",
        visual: null,
        marks: [name],
      })),
    };
    call
      .mockResolvedValueOnce(answer(JSON.stringify(raw), "paid/model"))
      .mockResolvedValueOnce(
        answer('{"strings":{"slides.0.idea":"A shorter idea."}}', "paid/model")
      );
    const run = await writeEnglishDeck(env, input);
    const retry = call.mock.calls[1][1][1].content;
    expect(retry).toContain("slides.0.idea");
    expect(retry).not.toContain("Previous answer");
    expect(run.deck?.slides[0].idea).toEqual([{ text: "A shorter idea." }]);
    expect(run.deck?.slides[1].title).toBe("A short title");
  });

  it("asks again from scratch after broken JSON instead of quoting it back", async () => {
    call.mockResolvedValue(answer('{"slides":[}', "paid/model"));
    await writeEnglishDeck(env, input);
    const [first, second] = call.mock.calls.map((c) => c[1]);
    expect(second).toEqual(first);
    expect(second[1].content).not.toContain("Previous answer");
  });
});
