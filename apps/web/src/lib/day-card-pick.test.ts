import { describe, expect, it } from "vitest";
import { hasDayOgCopy, pickDayCardItems } from "./day-card-pick";

describe("hasDayOgCopy", () => {
  it("english card takes a title without Vietnamese diacritics", () => {
    expect(
      hasDayOgCopy({ title: "OpenAI ships a model", title_vi: null }, "en")
    ).toBe(true);
  });

  it("english card drops a title with Vietnamese diacritics", () => {
    expect(
      hasDayOgCopy({ title: "Việt Nam ra mắt mô hình", title_vi: null }, "en")
    ).toBe(false);
  });

  it("vietnamese card needs a Vietnamese headline, never the English title", () => {
    expect(
      hasDayOgCopy({ title: "OpenAI ships a model", title_vi: null }, "vi")
    ).toBe(false);
    expect(
      hasDayOgCopy(
        { title: "OpenAI ships a model", title_vi: "OpenAI ra mắt mô hình" },
        "vi"
      )
    ).toBe(true);
    expect(
      hasDayOgCopy({ title: "Việt Nam ra mắt mô hình", title_vi: null }, "vi")
    ).toBe(true);
  });

  it("vietnamese card drops a translation that is still English", () => {
    expect(
      hasDayOgCopy(
        { title: "OpenAI ships a model", title_vi: "OpenAI ships a model" },
        "vi"
      )
    ).toBe(false);
  });
});

describe("pickDayCardItems", () => {
  it("keeps rank order inside the photo group, then the text tiles", () => {
    const items = [
      { id: "text-high", image_url: null },
      { id: "photo-a", image_url: "https://cdn.example/a.jpg" },
      {
        id: "headline",
        image_url: "https://huggingnews.com/og/story.png",
      },
      { id: "photo-b", image_url: "https://cdn.example/b.jpg" },
      { id: "photo-c", image_url: "https://cdn.example/c.jpg" },
      { id: "photo-d", image_url: "https://cdn.example/d.jpg" },
      { id: "photo-e", image_url: "https://cdn.example/e.jpg" },
      { id: "photo-f", image_url: "https://cdn.example/f.jpg" },
    ];
    expect(pickDayCardItems(items).map((item) => item.id)).toEqual([
      "photo-a",
      "photo-b",
      "photo-c",
      "photo-d",
      "photo-e",
      "photo-f",
    ]);
  });

  it("shows every story up to six, so a 4 or 5 story day loses none", () => {
    const expected = [1, 2, 3, 4, 5, 6, 6, 6];
    const counts = expected.map(
      (_, i) =>
        pickDayCardItems(
          Array.from({ length: i + 1 }, (_, j) => ({
            id: `s-${j}`,
            image_url: `https://cdn.example/${j}.jpg`,
          }))
        ).length
    );
    expect(counts).toEqual(expected);
  });

  it("fills a short day with text tiles after the photos", () => {
    const items = [
      { id: "text", image_url: null },
      { id: "photo", image_url: "https://cdn.example/a.jpg" },
    ];
    expect(pickDayCardItems(items).map((item) => item.id)).toEqual([
      "photo",
      "text",
    ]);
  });
});
