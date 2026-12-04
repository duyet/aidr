import { describe, expect, it } from "vitest";
import { localizedTitle } from "./display-title";

describe("localizedTitle", () => {
  const translated = {
    title: "Stripe buys OpenRouter",
    title_vi: "Stripe thâu tóm OpenRouter",
    source_lang: "en" as const,
  };
  const missing = {
    title: "Stripe buys OpenRouter",
    title_vi: null,
    source_lang: "en" as const,
  };

  it("uses the Vietnamese title when present in vi UI", () => {
    expect(localizedTitle(translated, "vi")).toEqual({
      text: "Stripe thâu tóm OpenRouter",
      fallbackFromEnglish: false,
    });
  });

  it("falls back to English and flags it when title_vi is missing", () => {
    expect(localizedTitle(missing, "vi")).toEqual({
      text: "Stripe buys OpenRouter",
      fallbackFromEnglish: true,
    });
  });

  it("treats a blank title_vi as missing, not as a translation", () => {
    expect(
      localizedTitle(
        { title: "Hello", title_vi: "   ", source_lang: "en" },
        "vi"
      )
    ).toEqual({
      text: "Hello",
      fallbackFromEnglish: true,
    });
  });

  it("always uses the English title in en UI", () => {
    expect(localizedTitle(translated, "en")).toEqual({
      text: "Stripe buys OpenRouter",
      fallbackFromEnglish: false,
    });
    expect(localizedTitle(missing, "en").fallbackFromEnglish).toBe(false);
  });

  it("hides the EN badge when the source is Vietnamese", () => {
    expect(
      localizedTitle(
        {
          title: "Z AI GLM-5.3 hòa Kimi K3 mô hình nguồn mở thông minh nhất",
          title_vi: null,
          source_lang: "vi",
        },
        "vi"
      )
    ).toEqual({
      text: "Z AI GLM-5.3 hòa Kimi K3 mô hình nguồn mở thông minh nhất",
      fallbackFromEnglish: false,
    });
  });

  it("hides the EN badge for a Vietnamese source title with no diacritics", () => {
    expect(
      localizedTitle(
        { title: "Gia Lai ra mat OpenAI", title_vi: null, source_lang: "vi" },
        "vi"
      ).fallbackFromEnglish
    ).toBe(false);
  });

  it("flags an English source title that carries a Vietnamese name", () => {
    expect(
      localizedTitle(
        { title: "Đỗ Nguyen joins OpenAI", title_vi: null, source_lang: "en" },
        "vi"
      )
    ).toEqual({ text: "Đỗ Nguyen joins OpenAI", fallbackFromEnglish: true });
  });
});

describe("localizedTitle wire markers", () => {
  // Rows stored before ingest stripped markers still paint without them.
  it("drops UPDATE: in English and Cập nhật: in Vietnamese", () => {
    const item = {
      title: "UPDATE: Qwen3.8 tops Cline",
      title_vi: "Cập nhật: Qwen3.8 dẫn đầu Cline",
      source_lang: "en" as const,
    };
    expect(localizedTitle(item, "en").text).toBe("Qwen3.8 tops Cline");
    expect(localizedTitle(item, "vi").text).toBe("Qwen3.8 dẫn đầu Cline");
  });
});
