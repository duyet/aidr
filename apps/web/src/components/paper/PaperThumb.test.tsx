/** @vitest-environment happy-dom */

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withLang } from "../../lib/locale-url";
import { rankedPaperPath } from "../../lib/paper";
import type { PaperCard as Card } from "../../lib/paper-board";
import { PaperCard } from "../papers/PaperCard";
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
    finding: null,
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
});
