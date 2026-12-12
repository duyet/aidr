import { describe, expect, it } from "vitest";
import {
  lengthRejection,
  lengthVerdicts,
  parseLengthAnswers,
} from "./parse.js";

const TITLE = "Acme releases Atlas, a 70B open model";
const SHORT =
  "Acme released Atlas, an open-weights model with 70B parameters. It uses a mixture-of-experts design.";
const SOURCE = `${TITLE}
Acme released Atlas on Tuesday, an open-weights model with 70B parameters trained on 12T tokens. It uses a mixture-of-experts design with 16 experts. The weights are available under an Apache 2.0 license on Hugging Face.`;
const VERY_SHORT =
  "Atlas was trained on 12T tokens and ships under Apache 2.0.";
const MEDIUM =
  "Atlas was trained on 12T tokens and uses a mixture-of-experts design with 16 experts. The weights ship under an Apache 2.0 license on Hugging Face, so teams can run it themselves.";

const en = (length: "very_short" | "medium", text: string) =>
  lengthRejection({
    lang: "en",
    length,
    text,
    title: TITLE,
    short: SHORT,
    source: SOURCE,
  });

describe("lengthRejection, English", () => {
  it("passes a faithful very short and medium", () => {
    expect(en("very_short", VERY_SHORT)).toBeNull();
    expect(en("medium", MEDIUM)).toBeNull();
  });

  it("rejects a number the source does not state", () => {
    expect(en("medium", MEDIUM.replace("16 experts", "99 experts"))).toBe(
      "numbers"
    );
  });

  it("rejects a medium under 1.4 times the card summary as no_more_facts", () => {
    expect(en("medium", "Atlas ships under an Apache 2.0 license.")).toBe(
      "no_more_facts"
    );
  });

  it("rejects a very short that is not shorter than the card summary", () => {
    expect(en("very_short", `${VERY_SHORT} ${VERY_SHORT}`)).toBe("length");
    expect(
      lengthRejection({
        lang: "en",
        length: "very_short",
        text: "Atlas was trained on 12T tokens and ships under Apache 2.0, in the open.",
        title: TITLE,
        short: "Atlas ships under Apache 2.0, trained on 12T tokens.",
        source: SOURCE,
      })
    ).toBe("not_shorter");
  });

  it("rejects over-limit text, an unfinished sentence, and page chrome", () => {
    expect(
      en("very_short", `${VERY_SHORT.slice(0, -1)} and ${"more ".repeat(20)}.`)
    ).toBe("length");
    expect(en("very_short", "Atlas was trained on 12T tokens")).toBe(
      "unfinished"
    );
    expect(
      en("very_short", "Read more about Atlas, trained on 12T tokens.")
    ).toBe("teaser");
  });

  it("rejects text that only repeats the headline", () => {
    expect(en("very_short", "Acme releases Atlas, a 70B open model.")).toBe(
      "repeat"
    );
  });
});

describe("lengthRejection, Vietnamese", () => {
  const VI_SHORT =
    "Acme vừa ra mắt Atlas, mô hình trọng số mở với 70B tham số. Mô hình dùng kiến trúc mixture-of-experts.";
  const vi = (length: "very_short" | "medium", text: string, english: string) =>
    lengthRejection({
      lang: "vi",
      length,
      text,
      title: "Acme ra mắt Atlas, mô hình mở 70B",
      short: VI_SHORT,
      source: `${english}\nAcme ra mắt Atlas, mô hình mở 70B`,
      english,
    });

  it("rejects a Vietnamese medium over 125% of the English one", () => {
    const long = `Atlas được huấn luyện trên 12T token và dùng kiến trúc mixture-of-experts với 16 chuyên gia. Trọng số được phát hành theo giấy phép Apache 2.0 trên Hugging Face, nên các nhóm kỹ thuật có thể tự chạy mô hình ngay trên hạ tầng riêng của mình mà không phụ thuộc vào ai.`;
    expect(long.length / MEDIUM.length).toBeGreaterThan(1.25);
    expect(vi("medium", long, MEDIUM)).toBe("ratio");
  });

  it("rejects Vietnamese text that is really English", () => {
    expect(vi("very_short", VERY_SHORT, VERY_SHORT)).toBe("language");
  });

  it("rejects a number the English version does not state", () => {
    expect(
      vi(
        "very_short",
        "Atlas được huấn luyện trên 99T token và phát hành theo Apache 2.0.",
        VERY_SHORT
      )
    ).toBe("numbers");
  });

  it("passes a faithful Vietnamese version", () => {
    expect(
      vi(
        "very_short",
        "Atlas được huấn luyện trên 12T token, phát hành theo Apache 2.0.",
        VERY_SHORT
      )
    ).toBeNull();
  });
});

describe("lengthVerdicts", () => {
  it("judges each length alone, so one bad length never rejects the other", () => {
    const verdicts = lengthVerdicts(
      { very_short: VERY_SHORT, medium: MEDIUM.replace("16", "99") },
      ["very_short", "medium"],
      en
    );
    expect(verdicts.very_short).toEqual({ ok: true, text: VERY_SHORT });
    expect(verdicts.medium).toEqual({ ok: false, reason: "numbers" });
  });

  it("marks a wanted length the model left out as missing", () => {
    const verdicts = lengthVerdicts({ very_short: VERY_SHORT }, ["medium"], en);
    expect(verdicts.medium).toEqual({ ok: false, reason: "missing" });
  });
});

describe("parseLengthAnswers", () => {
  it("keeps requested indexes once each, from results or a bare array", () => {
    const out = parseLengthAnswers(
      {
        results: [
          { i: 0, very_short: " a. " },
          { i: 0, very_short: "dup." },
          { i: 7, very_short: "stray." },
          { i: 1, medium: 3 },
        ],
      },
      new Set([0, 1])
    );
    expect(out.get(0)).toEqual({ very_short: "a." });
    expect(out.get(1)).toEqual({});
    expect(out.has(7)).toBe(false);
    expect(
      parseLengthAnswers([{ i: 0, medium: "m." }], new Set([0])).get(0)
    ).toEqual({ medium: "m." });
    expect(parseLengthAnswers("nope", new Set([0])).size).toBe(0);
  });
});
