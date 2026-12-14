import { describe, expect, it } from "vitest";
import type { Deck, TermId } from "../../src/lib/paper-deck";
import { deckStrings, translatedRawDeck } from "./deck";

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
