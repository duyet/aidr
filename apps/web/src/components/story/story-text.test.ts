import { describe, expect, it } from "vitest";
import { summaryField, summaryParts, titleParts } from "./story-text";

const item = {
  title: "OpenAI raises money",
  title_vi: "OpenAI gọi vốn",
  source_lang: "en" as const,
  summary: "English summary.",
  summary_vi: "Tóm tắt tiếng Việt.",
};
const single = { bilingual: false, first: "vi" } as const;
const both = (first: "vi" | "en") => ({ bilingual: true, first });

describe("titleParts", () => {
  it("shows only the page language when bilingual mode is off", () => {
    expect(titleParts(item, "vi", single)).toEqual([
      { lang: "vi", text: "OpenAI gọi vốn", second: false },
    ]);
    expect(titleParts(item, "en", single)).toEqual([
      { lang: "en", text: "OpenAI raises money", second: false },
    ]);
  });

  it("marks the English fallback on a Vietnamese page as en", () => {
    expect(titleParts({ ...item, title_vi: null }, "vi", single)).toEqual([
      { lang: "en", text: "OpenAI raises money", second: false },
    ]);
  });

  it("stacks both languages with the leading one first and the other second", () => {
    expect(
      titleParts(item, "en", both("vi")).map((p) => [p.lang, p.second])
    ).toEqual([
      ["vi", false],
      ["en", true],
    ]);
    expect(
      titleParts(item, "vi", both("en")).map((p) => [p.lang, p.second])
    ).toEqual([
      ["en", false],
      ["vi", true],
    ]);
  });

  it("never fills a missing column from the other language", () => {
    expect(titleParts({ ...item, title_vi: null }, "vi", both("vi"))).toEqual([
      { lang: "en", text: "OpenAI raises money", second: false },
    ]);
    expect(titleParts({ ...item, title_vi: "  " }, "en", both("vi"))).toEqual([
      { lang: "en", text: "OpenAI raises money", second: false },
    ]);
  });
});

describe("summaryParts", () => {
  it("shows the Vietnamese summary on a Vietnamese page and falls back to English, marked en", () => {
    expect(summaryParts(item, "vi", single)[0]).toMatchObject({ lang: "vi" });
    expect(summaryParts({ ...item, summary_vi: null }, "vi", single)).toEqual([
      { lang: "en", text: "English summary.", second: false },
    ]);
  });

  it("shows no paragraph for an empty English summary, and never the Vietnamese one", () => {
    expect(summaryParts({ ...item, summary: "" }, "en", single)).toEqual([]);
    expect(summaryParts({ ...item, summary: "  " }, "en", single)).toEqual([]);
  });

  it("shows both columns in bilingual mode and nothing for an empty story", () => {
    expect(summaryParts(item, "en", both("en")).map((p) => p.lang)).toEqual([
      "en",
      "vi",
    ]);
    expect(
      summaryParts({ summary: null, summary_vi: null }, "vi", both("vi"))
    ).toEqual([]);
  });
});

describe("summaryField", () => {
  it("targets the only text on screen, or the Vietnamese column of two", () => {
    const [vi, en] = summaryParts(item, "vi", both("vi"));
    expect(summaryField(vi, true)).toBe("summary");
    expect(summaryField(en, true)).toBeUndefined();
    expect(summaryField(en, false)).toBe("summary");
  });
});

describe("summaryParts length", () => {
  const withLengths = {
    ...item,
    summary_very_short: "Very short.",
    summary_very_short_vi: "Rất ngắn.",
    summary_medium: "A longer English summary of the story.",
    summary_medium_vi: null,
  };

  it("picks the saved length in the page language", () => {
    expect(
      summaryParts(withLengths, "en", { ...single, length: "very_short" })
    ).toEqual([
      { lang: "en", text: "Very short.", second: false, length: "very_short" },
    ]);
    expect(
      summaryParts(withLengths, "en", { ...single, length: "medium" })[0]?.text
    ).toBe("A longer English summary of the story.");
  });

  it("falls back to short in the same language, never to the other one", () => {
    expect(
      summaryParts(withLengths, "vi", { ...single, length: "medium" })
    ).toEqual([
      {
        lang: "vi",
        text: "Tóm tắt tiếng Việt.",
        second: false,
      },
    ]);
    const noEnglishMedium = { ...withLengths, summary_medium: undefined };
    expect(
      summaryParts(noEnglishMedium, "en", { ...single, length: "medium" })[0]
    ).toMatchObject({ text: "English summary." });
  });

  it("uses the same length in each bilingual column", () => {
    expect(
      summaryParts(withLengths, "en", {
        ...both("vi"),
        length: "very_short",
      }).map((p) => p.text)
    ).toEqual(["Rất ngắn.", "Very short."]);
  });

  it("never marks a version other than short as the editable summary", () => {
    const [part] = summaryParts(withLengths, "vi", {
      ...single,
      length: "very_short",
    });
    expect(summaryField(part, false)).toBeUndefined();
    const [short] = summaryParts(withLengths, "vi", single);
    expect(summaryField(short, false)).toBe("summary");
  });

  it("is today's short summary when no length is saved", () => {
    expect(summaryParts(withLengths, "en", single)[0]?.text).toBe(
      "English summary."
    );
  });
});
