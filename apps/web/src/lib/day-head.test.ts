import { describe, expect, it } from "vitest";
import { dayHeadDescription, dayHeadTitle, dayTopHeadlines } from "./day-head";
import { META_DESCRIPTION_MAX } from "./seo";

const DATE = "2026-11-28";

function item(id: string, title: string, title_vi: string | null = null) {
  return { id, title, title_vi, source_lang: "en" as const };
}

describe("dayTopHeadlines", () => {
  const ranked = [
    item("a", "A by rank", "A theo thứ hạng"),
    item("b", "B long title", "B tiêu đề dài"),
    item("c", "C only in English"),
  ];

  it("follows the brief first, and prefers a story's card headline", () => {
    const bullets = [{ text: "…", item_ids: ["b", "a"] }];
    const cards = new Map([["b", { en: "B card", vi: "B thẻ" }]]);
    expect(dayTopHeadlines(bullets, ranked, cards, "en")).toEqual([
      "B card",
      "A by rank",
      "C only in English",
    ]);
  });

  it("never names a story in the other language", () => {
    expect(
      dayTopHeadlines([], ranked, new Map([["c", { en: "C card" }]]), "vi")
    ).toEqual(["A theo thứ hạng", "B tiêu đề dài"]);
  });
});

describe("day page title", () => {
  it("starts with the words and the full date people search for", () => {
    expect(dayHeadTitle(DATE, ["Nova 9 ships"], "en")).toBe(
      "AI news November 28, 2026: Nova 9 ships | AI;DR"
    );
    expect(dayHeadTitle(DATE, ["Nova 9 ra mắt"], "vi")).toBe(
      "Tin AI ngày 28/11/2026: Nova 9 ra mắt | AI;DR"
    );
    expect(dayHeadTitle(DATE, [], "en")).toBe(
      "AI news November 28, 2026 | AI;DR"
    );
  });

  it("ends a long headline after a whole word", () => {
    const words = Array.from({ length: 30 }, (_, i) => `word${i}`);
    const title = dayHeadTitle(DATE, [words.join(" ")], "en");
    const kept = /: (.*)… \| AI;DR$/.exec(title)?.[1].split(" ") ?? [];
    expect(kept.length).toBeGreaterThan(3);
    expect(kept).toEqual(words.slice(0, kept.length));
  });
});

describe("day page description", () => {
  it("names the top stories, then the count", () => {
    expect(dayHeadDescription(DATE, ["One", "Two", "Three"], 109, "en")).toBe(
      "One; Two; Three. 109 ranked AI stories from November 28, 2026."
    );
    expect(dayHeadDescription(DATE, ["Một"], 109, "vi")).toBe(
      "Một. 109 tin AI được xếp hạng ngày 28/11/2026."
    );
  });

  it("drops whole headlines, not the count, when they do not fit", () => {
    const long = "headline ".repeat(10).trim();
    const text = dayHeadDescription(DATE, [long, `${long}!`, "Third"], 9, "en");
    expect(text.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX);
    expect(text).toBe(`${long}. 9 ranked AI stories from November 28, 2026.`);
  });
});
