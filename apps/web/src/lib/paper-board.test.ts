import { describe, expect, it } from "vitest";
import fixture from "../components/papers/__fixtures__/decks.json";
import {
  arxivYear,
  conceptEdges,
  leadFigure,
  leadSlideIndex,
  lineageByYear,
  median,
  numberHighlight,
  trendShape,
} from "./paper-board";
import type { Deck } from "./paper-deck";

const en = fixture["2612.11844"].en as unknown as Deck;
const vi = fixture["2612.11844"].vi as unknown as Deck;

describe("leadFigure", () => {
  it("leads with the results chart when the deck has one", () => {
    expect(leadSlideIndex(en)).toBe(4);
    expect(leadFigure(en)?.kind).toBe("bars");
  });

  it("falls back to slide 1 when no slide has a chart", () => {
    const noBars = {
      ...en,
      slides: en.slides.filter((s) => s.visual.kind !== "bars"),
    };
    expect(leadFigure(noBars)).toBe(noBars.slides[0].visual);
  });

  it("takes the figure from the language's own deck", () => {
    const figure = leadFigure(vi);
    expect(figure?.kind).toBe("bars");
    expect(figure).not.toEqual(leadFigure(en));
  });

  it("is null with no deck", () => {
    expect(leadFigure(null)).toBeNull();
  });
});

describe("trendShape", () => {
  const p = (day: string, rank: number) => ({ day, rank, score: 1 });
  it("draws a sparkline only from 3 stored days", () => {
    expect(
      trendShape([p("2026-12-12", 9), p("2026-12-13", 4), p("2026-12-14", 2)])
        .kind
    ).toBe("spark");
  });
  it("shows a slope from 2 days and nothing from fewer, never inventing a point", () => {
    expect(trendShape([p("2026-12-13", 4), p("2026-12-14", 2)])).toEqual({
      kind: "slope",
      from: p("2026-12-13", 4),
      to: p("2026-12-14", 2),
    });
    expect(trendShape([p("2026-12-14", 2)]).kind).toBe("none");
    expect(trendShape([]).kind).toBe("none");
  });
});

describe("conceptEdges", () => {
  it("joins only glossary terms marked on the same slide, counting shared slides", () => {
    const edges = conceptEdges(en);
    const ids = new Set(en.glossary.map((g) => g.id));
    expect(edges.length).toBeGreaterThan(0);
    for (const e of edges) {
      expect(ids.has(e.a) && ids.has(e.b)).toBe(true);
      const both = en.slides.filter((s) => {
        const marked = [...s.lede, ...s.idea, ...s.takeaway.text].flatMap(
          (x) => ("term" in x ? [x.term] : [])
        );
        return marked.includes(e.a) && marked.includes(e.b);
      });
      expect(e.shared).toBe(both.length);
    }
  });
});

describe("lineage", () => {
  it("dates a method by its origin arXiv id and ignores ids it cannot date", () => {
    expect(arxivYear("2612.07395")).toBe(2026);
    expect(arxivYear("1706.03762")).toBe(2017);
    expect(arxivYear("cs/0301001")).toBeNull();
    expect(arxivYear("1713.00001")).toBeNull();
    expect(arxivYear(null)).toBeNull();
  });
  it("groups methods by year, oldest first, without repeats", () => {
    expect(
      lineageByYear([
        { name: "RoPE", year: 2021 },
        { name: "MQA", year: 2019 },
        { name: "RoPE", year: 2021 },
        { name: "GQA", year: 2023 },
      ])
    ).toEqual([
      { year: 2019, names: ["MQA"] },
      { year: 2021, names: ["RoPE"] },
      { year: 2023, names: ["GQA"] },
    ]);
  });
});

describe("numberHighlight", () => {
  it("leads with the best highlighted bar over the best baseline", () => {
    const bars = leadFigure(en);
    const hi = numberHighlight(bars);
    expect(hi).toMatchObject({ value: 79.9, base: { value: 54.1 }, unit: "%" });
  });
  it("says nothing when the method does not beat a baseline", () => {
    expect(
      numberHighlight({
        kind: "bars",
        unit: "%",
        max: 100,
        bars: [
          { label: "Ours", value: 40, highlight: true },
          { label: "Base", value: 50 },
        ],
      })
    ).toBeNull();
    expect(numberHighlight(en.slides[0].visual)).toBeNull();
  });
  it("never sets a score on one benchmark against a score on another", () => {
    expect(
      numberHighlight({
        kind: "bars",
        unit: "%",
        max: 100,
        bars: [
          { label: "Ours, MATH", value: 80, highlight: true },
          { label: "Base, GSM8K", value: 50 },
        ],
      })
    ).toBeNull();
  });
  it("takes the lower middle as the median of an even count", () => {
    expect(median([4, 1, 3, 2])).toBe(2);
    expect(median([])).toBe(0);
  });
});
