/** @vitest-environment happy-dom */

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withLang } from "../../lib/locale-url";
import { type PaperOfDay, paperPath, rankedPaperPath } from "../../lib/paper";
import type { PaperCard as Card } from "../../lib/paper-board";
import type { Deck } from "../../lib/paper-deck";
import fixture from "../papers/__fixtures__/decks.json";
import { PaperCard, PaperFeature } from "../papers/PaperCard";
import { PaperThumb } from "./PaperThumb";

afterEach(cleanup);

// happy-dom reports every image as loaded with no pixels; a real browser says
// "not complete" until the picture arrives, which is what the component reads.
beforeEach(() => {
  Object.defineProperty(HTMLImageElement.prototype, "complete", {
    configurable: true,
    get: () => false,
  });
});

const SRC = "/api/paper-thumb/2612.11463?v=0123abcd";

describe("PaperThumb", () => {
  it("shows the proxy picture as a decorative image, never the publisher's address", () => {
    const { container } = render(
      <PaperThumb src={SRC} title="CausalViT" paperId="2612.11463" />
    );
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe(SRC);
    expect(img?.getAttribute("alt")).toBe("");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe(
      "true"
    );
    expect(container.querySelector("[data-paper-tile]")).toBeNull();
  });

  it("draws the initials tile when the paper has no picture", () => {
    const { container } = render(
      <PaperThumb src={null} title="Seoul Drive Model" paperId="2612.11222" />
    );
    const tile = container.querySelector("[data-paper-tile]");
    expect(tile?.textContent).toBe("SD");
    expect(container.querySelector("img")).toBeNull();
    expect(tile?.getAttribute("style")).toContain("--tc-light");
  });

  it("gives the same paper the same tile color every time", () => {
    const color = () =>
      render(<PaperThumb src={null} title="A B" paperId="2612.11222" />)
        .container.querySelector("[data-paper-tile]")
        ?.getAttribute("style");
    const first = color();
    cleanup();
    expect(color()).toBe(first);
  });

  it("falls back to the tile when the picture fails to load", () => {
    const { container } = render(
      <PaperThumb src={SRC} title="CausalViT: A Native" paperId="2612.11463" />
    );
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[data-paper-tile]")?.textContent).toBe(
      "CA"
    );
  });
});

const deck = fixture["2612.11844"].en as unknown as Deck;

function card(over: Partial<Card>): Card {
  return {
    paper_id: "2612.11463",
    title: "CausalViT: A Native Causal Vision Encoder",
    authors: [],
    listed_on: "2026-12-11",
    upvotes: 90,
    paper_url: "https://arxiv.org/abs/2612.11463",
    rank: 13,
    trend: [
      { day: "2026-12-12", score: 1, rank: 15 },
      { day: "2026-12-13", score: 1, rank: 14 },
      { day: "2026-12-14", score: 1, rank: 13 },
    ],
    deck: null,
    deck_elsewhere: false,
    thumbnail_url: SRC,
    facts: null,
    stories: 0,
    models: 0,
    ...over,
  };
}

describe("a ranked paper's picture", () => {
  it("shows the thumbnail and the trend, and links to the paper page", () => {
    const { container } = render(<PaperCard card={card({})} lang="en" />);
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      withLang(rankedPaperPath("2612.11463"), "en")
    );
    expect(link?.querySelector("img")?.getAttribute("src")).toBe(SRC);
    expect(link?.querySelector('[data-trend="spark"]')).not.toBeNull();
    expect(container.querySelector("details")).toBeNull();
  });

  it("draws the initials tile when a paper with no deck has no thumbnail", () => {
    const { container } = render(
      <PaperCard card={card({ thumbnail_url: null })} lang="en" />
    );
    expect(container.querySelector("[data-paper-tile]")?.textContent).toBe(
      "CA"
    );
    expect(container.querySelector("img")).toBeNull();
  });

  it("keeps the deck's figure first when a deck exists", () => {
    const { container } = render(<PaperCard card={card({ deck })} lang="en" />);
    const link = container.querySelector("a");
    expect(link?.querySelector("[data-visual]")).not.toBeNull();
    expect(link?.querySelector("img")).toBeNull();
    expect(link?.querySelector("[data-paper-tile]")).toBeNull();
    expect(container.querySelector("details")).toBeNull();
  });
});

describe("the paper of the day's picture", () => {
  const pick: PaperOfDay = {
    date: "2026-12-11",
    item_id: "abc",
    paper_id: "2612.11463",
    title: "CausalViT: A Native Causal Vision Encoder",
    title_vi: null,
    authors: ["Muxi Diao"],
    paper_url: "https://arxiv.org/abs/2612.11463",
    thumbnail_url: SRC,
    signals: { upvotes: 1, mentions: 1, importance: 7, points: 0, score: 2 },
    explainer_en: null,
    explainer_vi: null,
    related_news: [],
    models: [],
    lead_figure: { en: null, vi: null },
    abstract: "",
  };

  it("leads with the thumbnail when there is no deck figure and no diagram", () => {
    const { container } = render(
      <PaperFeature pick={pick} card={null} lang="en" />
    );
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      withLang(paperPath(pick.date), "en")
    );
    expect(link?.querySelector("img")?.getAttribute("src")).toBe(SRC);
    expect(link?.querySelector("h2")?.textContent).toContain("CausalViT");
    expect(container.querySelector("details")).toBeNull();
  });

  it("keeps a tile for a pick with no picture", () => {
    const { container } = render(
      <PaperFeature
        pick={{ ...pick, thumbnail_url: null }}
        card={null}
        lang="en"
      />
    );
    expect(container.querySelector("a [data-paper-tile]")?.textContent).toBe(
      "CA"
    );
  });
});
