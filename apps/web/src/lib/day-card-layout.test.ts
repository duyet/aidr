import { describe, expect, it } from "vitest";
import {
  chooseDayCardLayout,
  type DayCardLayout,
  type DayCardStory,
  layoutStories,
} from "./day-card-layout";
import type { StoryOgImage } from "./story-og";

const PHOTO: StoryOgImage = {
  dataUri: "data:image/png;base64,AAAA",
  mimeType: "image/png",
  byteLength: 3,
  width: 400,
  height: 300,
};

function stories(pattern: string): DayCardStory[] {
  return [...pattern].map((ch, i) => ({
    id: `s${i + 1}`,
    rank: i + 1,
    title: `Story ${i + 1}`,
    kicker: "",
    image: ch === "P" ? PHOTO : null,
  }));
}

function slots(layout: DayCardLayout): Record<string, number[] | boolean> {
  const ranks = (list: readonly DayCardStory[]) => list.map((s) => s.rank);
  switch (layout.variant) {
    case "empty":
      return { pending: layout.pending };
    case "single":
      return { lead: [layout.lead.rank] };
    case "split":
      return { pair: ranks(layout.pair) };
    case "mosaic":
      return {
        lead: [layout.lead.rank],
        tiles: ranks(layout.tiles),
        rows: ranks(layout.rows),
      };
    case "lead-list":
    case "headlines":
      return { lead: [layout.lead.rank], rows: ranks(layout.rows) };
  }
}

const fit = () => true;

describe("chooseDayCardLayout", () => {
  it.each([
    ["", true, "empty", { pending: true }],
    ["", false, "empty", { pending: false }],
    ["P", false, "single", { lead: [1] }],
    ["-", true, "single", { lead: [1] }],
    ["PP", false, "split", { pair: [1, 2] }],
    ["P-", false, "lead-list", { lead: [1], rows: [2] }],
    ["P--", false, "lead-list", { lead: [1], rows: [2, 3] }],
    ["PP----", false, "lead-list", { lead: [1], rows: [2, 3, 4, 5, 6] }],
    ["PPP", false, "mosaic", { lead: [1], tiles: [2, 3], rows: [] }],
    ["PPPP", false, "mosaic", { lead: [1], tiles: [2, 3], rows: [4] }],
    ["PPPPP", false, "mosaic", { lead: [1], tiles: [2, 3, 4, 5], rows: [] }],
    ["PPPPPP", false, "mosaic", { lead: [1], tiles: [2, 3, 4, 5], rows: [6] }],
    ["PPP---", false, "mosaic", { lead: [1], tiles: [2, 3], rows: [4, 5, 6] }],
    ["------", false, "headlines", { lead: [1], rows: [2, 3, 4, 5, 6] }],
    ["-PPPPP", false, "headlines", { lead: [1], rows: [2, 3, 4, 5, 6] }],
  ] as const)("%s (today=%s) → %s", (pattern, today, variant, expected) => {
    const layout = chooseDayCardLayout(stories(pattern), today, fit);
    expect(layout.variant).toBe(variant);
    expect(slots(layout)).toEqual(expected);
  });

  it("never moves a later photo above a story whose photo failed", () => {
    const layout = chooseDayCardLayout(stories("PP-PPP"), false, fit);
    expect(layout.variant).toBe("lead-list");
    expect(layoutStories(layout).map((s) => s.rank)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it("moves stories from the 2×2 block to rows when their headlines don't fit it", () => {
    const layout = chooseDayCardLayout(stories("PPPPPP"), false, () => false);
    expect(slots(layout)).toEqual({
      lead: [1],
      tiles: [2, 3],
      rows: [4, 5, 6],
    });
  });

  it("puts every story on the card exactly once, in digest order", () => {
    for (const pattern of ["P", "PP", "P-P", "PPPP-P", "-P-P-P", "PPPPPP"]) {
      const input = stories(pattern);
      const layout = chooseDayCardLayout(input, false, fit);
      expect(layoutStories(layout).map((s) => s.id)).toEqual(
        input.map((s) => s.id)
      );
    }
  });
});
