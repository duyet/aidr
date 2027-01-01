import { describe, expect, it } from "vitest";
import { cardFacts, englishDecimals } from "./card-facts";

const values = (lang: "en" | "vi", ...list: string[]) =>
  cardFacts(
    list.map((value) => ({ value, label: "label" })),
    lang
  ).map((fact) => fact.value);

describe("cardFacts", () => {
  it("writes English decimals with a point and leaves thousands alone", () => {
    expect(
      values("en", "85,3%", "1,8 trillion", "220,000", "$1,250,000")
    ).toEqual(["85.3%", "1.8 trillion", "220,000", "$1,250,000"]);
    expect(englishDecimals("from 1,8 to 2,45 in 12,000 runs")).toBe(
      "from 1.8 to 2.45 in 12,000 runs"
    );
  });

  it("keeps the Vietnamese comma", () => {
    expect(values("vi", "85,3%", "1,8 nghìn tỷ")).toEqual([
      "85,3%",
      "1,8 nghìn tỷ",
    ]);
  });

  it("drops a model name and a bare year, which are not figures", () => {
    expect(values("en", "Opus 5.6", "GPT-6.3", "2027")).toEqual([]);
    expect(values("vi", "năm 2027")).toEqual([]);
  });

  it("keeps amounts, dates, ranks and changes", () => {
    const en = ["US$40M", "Dec 28", "14% → 84%", "up to 9x", "Q3 2026", "200B"];
    expect(values("en", ...en)).toEqual(en);
    const vi = ["30 USD", "ngày 28/12", "hơn 200 tỷ", "thứ 3"];
    expect(values("vi", ...vi)).toEqual(vi);
  });
});
