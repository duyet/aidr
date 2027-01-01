import { describe, expect, it } from "vitest";
import { type CardCheckInput, cardVerdict, parseCardAnswers } from "./parse.js";

const SOURCE = `xAI releases Grok 5
xAI released Grok 5 on May 7. It scores 60 points on the Artificial Analysis index, up from 52, behind two rivals. Training took 11 days and cost $4.8K a run. It lifts ARC-AGI-3 from 14% to 84.5%.`;

const EN = {
  headline: "Grok 5 places third with 60 points",
  summary:
    "The score is up from 52 and sits behind two rivals on the Artificial Analysis index.",
  more: "Training took 11 days.",
  facts: [
    { value: "60", label: "Artificial Analysis index" },
    { value: "14% -> 84.5%", label: "on ARC-AGI-3" },
  ],
};
const VI = {
  headline: "Grok 5 đứng thứ ba với 60 điểm",
  summary:
    "Mô hình tăng từ 52 điểm và chỉ sau hai đối thủ trên chỉ số Artificial Analysis.",
  more: "Mỗi lượt huấn luyện tốn 4.800 USD, bắt đầu ngày 7 tháng 5.",
  facts: [{ value: "84,5%", label: "trên ARC-AGI-3" }],
};

const verdict = (
  answer: Record<string, unknown>,
  lang: CardCheckInput["lang"] = "en"
) =>
  cardVerdict({
    lang,
    answer: { ...(lang === "en" ? EN : VI), ...answer },
    title: "xAI releases Grok 5",
    source: SOURCE,
  });
const reason = (...args: Parameters<typeof verdict>) => {
  const v = verdict(...args);
  return v.ok ? "ok" : v.reason;
};
const facts = (...args: Parameters<typeof verdict>) => {
  const v = verdict(...args);
  return v.ok ? v.card.facts : null;
};

describe("cardVerdict", () => {
  it("keeps a grounded card in each language", () => {
    expect(verdict({ headline: `${EN.headline}.` })).toEqual({
      ok: true,
      card: {
        ...EN,
        facts: [EN.facts[0], { value: "14% → 84.5%", label: "on ARC-AGI-3" }],
      },
    });
    // "$4.8K" is "4.800 USD" and "May 7" is "7 tháng 5" in Vietnamese.
    expect(verdict({}, "vi")).toEqual({ ok: true, card: VI });
  });

  it.each(["headline", "summary", "more"])(
    "rejects a number in the %s that the story never states",
    (field) => {
      const en = EN[field as "headline"].replace(/\d+/, "97");
      const vi = VI[field as "headline"].replace(/\d+/, "97");
      expect(reason({ [field]: en })).toBe("numbers");
      expect(reason({ [field]: vi }, "vi")).toBe("numbers");
    }
  );

  it("drops a bad fact and keeps the card and its other facts", () => {
    const good = { value: "11 days", label: "to train" };
    const bad = [
      { value: "75", label: "points" },
      { value: "60", label: "points above 99 rivals" },
      { value: "third", label: "on the index" },
      { value: "60 points in all now", label: "on the index" },
      { value: "52", label: "x".repeat(41) },
      { value: "52" },
      null,
    ];
    expect(facts({ facts: [...bad, good, good] })).toEqual([good]);
    expect(facts({ facts: "none" })).toEqual([]);
    expect(
      facts(
        {
          facts: [
            { value: "84.5%", label: "trên ARC-AGI-3" },
            { value: "60", label: "điểm" },
          ],
        },
        "vi"
      )
    ).toEqual([{ value: "60", label: "điểm" }]);
  });

  it("keeps at most four facts, in the order given", () => {
    const five = ["60", "52", "11", "14%", "84.5%"].map((value) => ({
      value,
      label: "a label",
    }));
    expect(facts({ facts: five })).toEqual(five.slice(0, 4));
  });

  it("judges lengths, repeats, teasers and unfinished text", () => {
    expect(reason({ headline: `Grok 5 ${"very ".repeat(14)}good` })).toBe(
      "length"
    );
    expect(reason({ summary: `It ${"really ".repeat(30)}works.` })).toBe(
      "length"
    );
    expect(reason({ summary: EN.headline })).toBe("repeat");
    expect(reason({ summary: "The score is up from" })).toBe("unfinished");
    expect(reason({ headline: "Grok 5 places third with the" })).toBe(
      "unfinished"
    );
    expect(reason({ headline: "Is Grok 5 the best model?" })).toBe("teaser");
    expect(reason({ more: "Read more on the xAI site." })).toBe("teaser");
    expect(reason({ summary: "It is a groundbreaking release." })).toBe("hype");
    expect(reason({ summary: undefined })).toBe("missing");
  });

  it("cuts a long summary back to the sentences that fit", () => {
    const first = EN.summary;
    const v = verdict({ summary: `${first} It ${"also ".repeat(30)}works.` });
    expect(v.ok && v.card.summary).toBe(first);
  });

  it("never takes one language for the other", () => {
    expect(reason(VI)).toBe("language");
    expect(reason(EN, "vi")).toBe("language");
  });
});

describe("parseCardAnswers", () => {
  it("keeps the first answer of each requested story", () => {
    const out = parseCardAnswers(
      {
        results: [
          { i: 0, en: EN, vi: "no" },
          { i: 0, vi: VI },
          { i: 1 },
          { i: 7, en: EN },
        ],
      },
      new Set([0, 1])
    );
    expect([...out]).toEqual([[0, { en: EN }]]);
  });
});
