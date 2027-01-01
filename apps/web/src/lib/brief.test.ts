import { describe, expect, it } from "vitest";
import { briefStories, cardFace } from "./brief";
import type { BriefCard, BriefItem } from "./types";

const view = { bilingual: false, bilingualFirst: "vi" } as const;
const item: BriefItem = {
  id: "abcdef0123456789",
  category: "Models",
  tags: ["openai"],
  image_url: "https://example.com/a.jpg",
  title: "The headline",
  title_vi: null,
  source_lang: "en",
};
const items = new Map([[item.id, item]]);
const bullet = { text: "One sentence.", item_ids: [item.id, "other"] };

describe("briefStories", () => {
  it("leads with the story's headline and keeps the sentence under it", () => {
    const [story] = briefStories([bullet], [], items, "en", view);
    expect(story).toMatchObject({
      title: { text: "The headline" },
      text: "One sentence.",
      relatedIds: ["other"],
      path: "/abcdef01?lang=en",
      image: "https://example.com/a.jpg",
    });
  });

  it("uses the Vietnamese sentence when the story has no Vietnamese title", () => {
    const [story] = briefStories(
      [{ ...bullet, text: "Một câu." }],
      [],
      items,
      "vi",
      view
    );
    expect(story.title).toEqual({ lang: "vi", text: "Một câu." });
    expect(story.text).toBeNull();
  });

  it("does not print a sentence that repeats the headline", () => {
    const same = { ...bullet, text: "The headline" };
    expect(briefStories([same], [], items, "en", view)[0].text).toBeNull();
  });

  it("still shows a bullet whose story is not loaded", () => {
    const [story] = briefStories([bullet], [], new Map(), "en", view);
    expect(story.title.text).toBe("One sentence.");
    expect(story.item).toBeNull();
  });
});

describe("cardFace", () => {
  const [story] = briefStories([bullet], [], items, "en", view);
  const card: BriefCard = {
    text: {
      vi: { headline: "Tiêu đề ngắn", summary: "Ý.", more: null, facts: [] },
    },
    sources: [],
  };

  it("never prints one language's card in the other", () => {
    expect(cardFace(story, card, "en", view)).toMatchObject({
      headline: { lang: "en", text: "The headline" },
      summary: { lang: "en", text: "One sentence." },
      facts: [],
    });
  });

  it("prints the card in its own language", () => {
    expect(cardFace(story, card, "vi", view).headline).toEqual({
      lang: "vi",
      text: "Tiêu đề ngắn",
    });
  });

  it("puts the other language's headline second in bilingual mode", () => {
    const both = { bilingual: true, bilingualFirst: "vi" } as const;
    expect(cardFace(story, card, "en", both).second).toMatchObject({
      lang: "en",
      text: "The headline",
    });
  });
});
