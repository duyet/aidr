/** @vitest-environment happy-dom */

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PaperOfDay } from "../../lib/paper";
import { PaperOfDayView } from "./PaperOfDayView";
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

describe("PaperOfDayView thumbnail slot", () => {
  const paper: PaperOfDay = {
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
  };

  it("puts the picture in the header, beside the title", () => {
    const { container } = render(<PaperOfDayView paper={paper} lang="en" />);
    const header = container.querySelector("header");
    expect(header?.querySelector("img")?.getAttribute("src")).toBe(SRC);
    expect(header?.querySelector("h1")?.textContent).toContain("CausalViT");
  });

  it("keeps a tile in the header for a paper with no picture", () => {
    const { container } = render(
      <PaperOfDayView paper={{ ...paper, thumbnail_url: null }} lang="en" />
    );
    expect(
      container.querySelector("header [data-paper-tile]")?.textContent
    ).toBe("CA");
  });
});
