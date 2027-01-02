import { describe, expect, it } from "vitest";
import type { PaperCard } from "./paper-board";
import { paperHeadDescription } from "./paper-head";
import { META_DESCRIPTION_MAX } from "./seo";

function card(lede: string | null, finding: string | null) {
  return {
    paper_id: "2612.00001",
    authors: ["A One", "B Two", "C Three", "D Four", "E Five"],
    deck: lede === null ? null : { slides: [{ lede: [{ text: lede }] }] },
    finding: finding === null ? null : { title: finding },
  } as unknown as PaperCard;
}

describe("paperHeadDescription", () => {
  it("joins the first slide's summary and the main finding", () => {
    expect(
      paperHeadDescription(
        card("An agent builds a game.", "25 of 53 passers failed earlier"),
        "en"
      )
    ).toBe("An agent builds a game. 25 of 53 passers failed earlier.");
  });

  it("keeps the whole summary and drops the finding when both do not fit", () => {
    const lede = `${"word ".repeat(36)}end.`;
    expect(
      paperHeadDescription(card(lede, "A finding that is long"), "en")
    ).toBe(lede);
  });

  it("never goes past the description limit", () => {
    expect(
      paperHeadDescription(card("word ".repeat(80), null), "en").length
    ).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
  });

  it("names the authors when there are no slides in the page's language", () => {
    expect(paperHeadDescription(card(null, null), "en")).toBe(
      "arXiv paper 2612.00001 by A One, B Two, C Three and 2 others."
    );
    expect(paperHeadDescription(card(null, null), "vi")).toBe(
      "Bài báo arXiv 2612.00001 của A One, B Two, C Three và 2 tác giả khác."
    );
  });
});
