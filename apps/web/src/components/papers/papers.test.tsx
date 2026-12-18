/** @vitest-environment happy-dom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { withLang } from "../../lib/locale-url";
import { type PaperOfDay, paperPath, rankedPaperPath } from "../../lib/paper";
import type { PaperCard as Card, PaperFacts } from "../../lib/paper-board";
import {
  conceptEdges,
  leadFigure,
  leadSlideIndex,
  numberHighlight,
} from "../../lib/paper-board";
import type { Deck, Visual } from "../../lib/paper-deck";
import fixture from "./__fixtures__/decks.json";
import { FlashCards, Slides, softHyphens } from "./DeckParts";
import { DeckVisual, NumberHighlight } from "./DeckVisual";
import {
  ConceptMap,
  Lineage,
  Quadrant,
  SourceGraph,
  TrendSpark,
} from "./Figures";
import {
  PaperCard,
  PaperDetail,
  PaperFeature,
  PaperOpenBody,
} from "./PaperCard";

afterEach(cleanup);

const en = fixture["2612.11844"].en as unknown as Deck;
const vi = fixture["2612.11844"].vi as unknown as Deck;
const grid = fixture.grid as unknown as Visual;
const visualOf = (deck: Deck, kind: Visual["kind"]) =>
  deck.slides.find((s) => s.visual.kind === kind)?.visual as Visual;

const facts: PaperFacts = {
  found: ["hf", "pwc", "repo"],
  swept: true,
  org: "OpenDCAI",
  githubRepo: "https://github.com/OpenDCAI/Coding2Anything",
  githubStars: 1200,
  modelRepos: [],
  methodCount: 3,
  taskCount: 2,
  lineage: [
    { name: "PPO", year: 2017 },
    { name: "GRPO", year: 2024 },
  ],
  xHandle: null,
};

function card(over: Partial<Card>): Card {
  return {
    paper_id: "2612.11844",
    title: "Coding2Anything: Code as the Interface",
    authors: [],
    listed_on: "2026-12-12",
    upvotes: 194,
    paper_url: "https://arxiv.org/abs/2612.11844",
    rank: 9,
    trend: [],
    deck: en,
    deck_elsewhere: false,
    thumbnail_url: null,
    facts,
    stories: 1,
    models: 0,
    ...over,
  };
}

describe("deck figures", () => {
  it.each([
    ["flow", visualOf(en, "flow")],
    ["compare", visualOf(en, "compare")],
    ["rows", visualOf(en, "rows")],
    ["bars", visualOf(en, "bars")],
    ["grid", grid],
  ] as const)("draws the %s diagram from a real deck", (kind, visual) => {
    const { container } = render(<DeckVisual visual={visual} lang="en" />);
    expect(container.querySelector(`[data-visual="${kind}"]`)).not.toBeNull();
    if (visual.caption) expect(screen.getByText(visual.caption)).toBeTruthy();
  });

  it("draws the method's bars in the highlight and the baselines plain, on one scale", () => {
    const bars = visualOf(en, "bars") as Extract<Visual, { kind: "bars" }>;
    const { container } = render(<DeckVisual visual={bars} lang="en" />);
    expect(container.querySelectorAll('[data-bar="method"]').length).toBe(
      bars.bars.filter((b) => b.highlight).length
    );
    expect(container.querySelectorAll('[data-bar="baseline"]').length).toBe(
      bars.bars.filter((b) => !b.highlight).length
    );
    expect(screen.getByText("The paper's method")).toBeTruthy();
  });

  it("shows every slide in the HTML with its position", () => {
    const { container } = render(<Slides deck={en} lang="en" />);
    expect(container.querySelectorAll("[data-slide]").length).toBe(
      en.slides.length
    );
    expect(screen.getByText(`1 / ${en.slides.length}`)).toBeTruthy();
  });

  it("gives each glossary term a flash card that flips with no script", () => {
    const { container } = render(
      <FlashCards deck={en} lang="en" idPrefix="t" />
    );
    const boxes = container.querySelectorAll('input[type="checkbox"]');
    expect(boxes.length).toBe(en.glossary.length);
    expect(
      screen.getByLabelText(`Flip the card for ${en.glossary[0].term}`)
    ).toBeTruthy();
    expect(screen.getByText(en.glossary[0].short)).toBeTruthy();
  });

  it("joins the terms that share a slide in the concept map", () => {
    const { container } = render(
      <ConceptMap deck={en} name="Coding2Anything" lang="en" />
    );
    expect(container.querySelectorAll("[data-term]").length).toBe(
      en.glossary.length
    );
    expect(container.querySelectorAll("[data-edge]").length).toBe(
      conceptEdges(en).length
    );
  });
});

describe("long words on a narrow card", () => {
  it("offers a hyphen break inside a long word and leaves short words alone", () => {
    const hyphenated = softHyphens("Coding2Anything");
    expect(hyphenated).toContain("\u00AD");
    expect(hyphenated.replaceAll("\u00AD", "")).toBe("Coding2Anything");
    expect(softHyphens("Coding agent")).toBe("Coding agent");
    expect(softHyphens("Task-sufficient representation")).toContain(
      "represe\u00ADntation"
    );
  });

  it("never offers a break inside a piece of 8 characters or fewer", () => {
    for (const word of ["Interpreter", "counterfactual", "Mixture-of-Experts"])
      for (const piece of softHyphens(word).split(/[\u00AD-]/))
        expect(piece.length).toBeLessThanOrEqual(8);
  });
});

describe("the number", () => {
  it("states a gap between percentages in points, in the page's own number format", () => {
    const hi = numberHighlight(leadFigure(vi));
    if (!hi) throw new Error("the fixture deck has a result to lead with");
    render(<NumberHighlight value={hi} lang="vi" />);
    expect(screen.getByText("79,9%")).toBeTruthy();
    expect(
      screen.getByText("+25,8 điểm so với Dự đoán, GSM8K (54,1%)")
    ).toBeTruthy();
    cleanup();
    render(
      <NumberHighlight
        value={numberHighlight(leadFigure(en)) as NonNullable<typeof hi>}
        lang="en"
      />
    );
    expect(
      screen.getByText("+25.8 pts over Predicted, GSM8K (54.1%)")
    ).toBeTruthy();
  });
});

describe("source and context", () => {
  it("draws read sources solid and missing ones dashed once the sweep ran", () => {
    const { container } = render(
      <SourceGraph
        facts={facts}
        stories={1}
        name="Coding2Anything"
        upvotes={194}
        lang="en"
      />
    );
    const found = (k: string) =>
      container
        .querySelector(`[data-source="${k}"]`)
        ?.getAttribute("data-found");
    expect(found("hf")).toBe("1");
    expect(found("aidr")).toBe("1");
    expect(found("x")).toBe("0");
    expect(found("fulltext")).toBe("0");
  });

  it("hides missing sources when the sweep never ran, since nothing was looked for", () => {
    const { container } = render(
      <SourceGraph
        facts={{ ...facts, swept: false }}
        stories={0}
        name="C"
        upvotes={1}
        lang="en"
      />
    );
    expect(container.querySelector('[data-found="0"]')).toBeNull();
  });

  it("lists the lineage by year", () => {
    render(<Lineage facts={facts} lang="vi" />);
    expect(screen.getByText("2017")).toBeTruthy();
    expect(screen.getByText("GRPO")).toBeTruthy();
    expect(screen.getByText("Dựa trên")).toBeTruthy();
  });

  it("places every paper with both numbers on the quadrant and labels the marked ones", () => {
    const points = Array.from({ length: 9 }, (_, i) => ({
      paper_id: `p${i}`,
      title: `Paper ${i}: a title`,
      upvotes: 10 + i * 20,
      stars: 5 + i * 100,
    }));
    const { container } = render(
      <Quadrant points={points} highlight={new Set(["p3"])} lang="en" />
    );
    expect(container.querySelectorAll("circle").length).toBe(9);
    expect(
      container.querySelector('[data-marked="p3"]')?.textContent
    ).toContain("Paper 3");
  });
});

describe("trend over time", () => {
  const p = (day: string, rank: number) => ({ day, rank, score: 1 });
  it("draws a sparkline from 3 stored days", () => {
    const { container } = render(
      <TrendSpark
        points={[p("2026-12-12", 9), p("2026-12-13", 6), p("2026-12-14", 2)]}
        lang="en"
      />
    );
    expect(container.querySelector('[data-trend="spark"] path')).not.toBeNull();
    expect(screen.getByText("#2")).toBeTruthy();
  });
  it("shows the slope from 2 days and nothing from 1", () => {
    render(
      <TrendSpark points={[p("2026-12-13", 7), p("2026-12-14", 2)]} lang="en" />
    );
    expect(screen.getByText("Up 5 since Dec 13")).toBeTruthy();
    cleanup();
    const { container } = render(
      <TrendSpark points={[p("2026-12-14", 2)]} lang="en" />
    );
    expect(container.innerHTML).toBe("");
  });
});

const pick: PaperOfDay = {
  date: "2026-12-12",
  item_id: "item",
  paper_id: "2612.11844",
  title: "Coding2Anything: Code as the Interface",
  title_vi: null,
  authors: ["A. Author"],
  paper_url: "https://arxiv.org/abs/2612.11844",
  thumbnail_url: null,
  signals: { upvotes: 194, mentions: 2, importance: 8, points: 1, score: 3 },
  explainer_en: null,
  explainer_vi: null,
  related_news: [],
  models: [],
  lead_figure: { en: null, vi: null },
  abstract: "",
};

describe("English and Vietnamese", () => {
  it("links an English card to its page and does not expand in place", () => {
    const { container } = render(<PaperCard card={card({})} lang="en" />);
    expect(container.querySelector("details")).toBeNull();
    expect(container.innerHTML).not.toContain("col-span-full");
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      withLang(rankedPaperPath("2612.11844"), "en")
    );
    expect(link?.querySelector("[data-visual='bars']")).not.toBeNull();
    expect(screen.getByText("Read the slides")).toBeTruthy();
  });

  it("shows the Vietnamese lead on a Vietnamese page and links there", () => {
    const { container } = render(
      <PaperCard card={card({ deck: vi })} lang="vi" />
    );
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      withLang(rankedPaperPath("2612.11844"), "vi")
    );
    const lead = vi.slides[leadSlideIndex(vi) ?? 0];
    expect(container.textContent).toContain(lead.title);
    for (const slide of en.slides)
      expect(container.textContent).not.toContain(slide.title);
    expect(screen.getByText("Xem các slide")).toBeTruthy();
  });

  it("does not disclose another language's slides inside the card", () => {
    const { container } = render(
      <PaperCard card={card({ deck: null, deck_elsewhere: true })} lang="vi" />
    );
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector("[data-deck-state]")).toBeNull();
    expect(container.querySelector("[data-visual]")).toBeNull();
    for (const slide of en.slides)
      expect(container.textContent).not.toContain(slide.title);
  });

  it("says the slides are not in Vietnamese yet on the detail body", () => {
    const { container } = render(
      <PaperOpenBody
        card={card({ deck: null, deck_elsewhere: true })}
        lang="vi"
        idPrefix="x"
      />
    );
    expect(
      container.querySelector('[data-deck-state="other-language"]')?.textContent
    ).toBe("Slide của bài báo này chưa có bản tiếng Việt.");
  });

  it("keeps a paper with neither deck nor sources as a link, not a disclosure", () => {
    const { container } = render(
      <PaperCard card={card({ deck: null, facts: null })} lang="en" />
    );
    expect(container.querySelector("details")).toBeNull();
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      withLang(rankedPaperPath("2612.11844"), "en")
    );
    expect(link?.textContent).toContain("Coding2Anything");
  });

  it("links the paper of the day to its day page without a disclosure", () => {
    const { container } = render(
      <PaperFeature pick={pick} card={card({})} lang="en" />
    );
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector("[data-slide]")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      withLang(paperPath(pick.date), "en")
    );
    expect(container.querySelector("[data-visual='bars']")).not.toBeNull();
  });

  it("renders the day's slides, facts and sources on the page", () => {
    const { container } = render(
      <PaperDetail pick={pick} card={card({})} lang="en" />
    );
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toContain(
      "Coding2Anything"
    );
    expect(container.querySelectorAll("[data-slide]").length).toBe(
      en.slides.length
    );
    expect(container.querySelector('[data-source="hf"]')).not.toBeNull();
    expect(
      container.querySelector('a[href="https://arxiv.org/abs/2612.11844"]')
    ).not.toBeNull();
  });

  it("shows the paper's own abstract in English and hides a fragment", () => {
    const sentence =
      "We train a tiny model that routes each token before the decoder runs.";
    const tldr = "An AI one-liner that must not be labeled the abstract.";
    const shown = render(
      <PaperDetail
        pick={{
          ...pick,
          abstract: `  ${sentence}  `,
          explainer_vi: {
            tldr,
            problem: "P",
            idea: "I",
            steps: ["S1", "S2"],
            result: "R",
            limits: "L",
          },
        }}
        card={null}
        lang="vi"
      />
    );
    const section = shown.container.querySelector("[data-paper-abstract]");
    expect(section?.querySelector("h2")?.textContent).toBe("Abstract");
    expect(section?.textContent).toContain(sentence);
    expect(section?.textContent).not.toContain(tldr);
    cleanup();

    const hidden = render(
      <PaperDetail
        pick={{
          ...pick,
          abstract: "abs",
          explainer_en: {
            tldr,
            problem: "P",
            idea: "I",
            steps: ["S1", "S2"],
            result: "R",
            limits: "L",
          },
        }}
        card={null}
        lang="en"
      />
    );
    expect(hidden.container.querySelector("[data-paper-abstract]")).toBeNull();
    expect(hidden.container.textContent).toContain(tldr);
  });
});
