import { describe, expect, it } from "vitest";
import {
  autoChecks,
  type ExplainInput,
  RUBRIC,
  scoreExplain,
} from "../../scripts/review/explain";

const EN_STORY = {
  id: "a".repeat(64),
  title: "Acme releases Atlas, a 70B open model",
  summary:
    "Acme released Atlas, an open-weights model with 70B parameters. It uses a mixture-of-experts design and runs on a single GPU server.",
};
const EN_GOOD = {
  simple:
    "Acme published a large AI model that anyone can download and run. It is built from many small specialist parts, so it needs less hardware than its size suggests.",
  why: "Teams can run it on their own servers instead of paying for a hosted service.",
  terms: [
    {
      term: "open-weights",
      definition: "The trained numbers inside the model are public.",
    },
  ],
};

const input = (answer: unknown, lang: "en" | "vi" = "en"): ExplainInput => ({
  lang,
  provenance: "prepared",
  stories: [{ ...EN_STORY, answer }],
});

describe("explain review rubric", () => {
  it("is 10 points with seven automatic rows", () => {
    expect(RUBRIC.reduce((sum, row) => sum + row.points, 0)).toBe(10);
    expect(RUBRIC.filter((r) => r.auto)).toHaveLength(7);
  });

  it("passes every automatic row on a good answer", () => {
    const report = scoreExplain(input(EN_GOOD));
    expect(report.lost).toBe(0);
    expect(report.earned).toBe(7);
    expect(report.open).toBe(3);
  });

  it("fails present when a story has no answer", () => {
    expect(autoChecks(input(null)).present).toHaveLength(1);
  });

  it("fails language for a Vietnamese answer in the English slot", () => {
    const vi = {
      ...EN_GOOD,
      simple:
        "Acme công bố một mô hình AI lớn mà ai cũng tải về và chạy được trên máy chủ riêng của mình.",
    };
    const result = autoChecks(input(vi));
    expect(result.language).toHaveLength(1);
    expect(result.present).toEqual([]);
  });

  it("fails numbers for a figure the story does not hold", () => {
    const bad = { ...EN_GOOD, why: "It was trained on 900B tokens of text." };
    expect(autoChecks(input(bad)).numbers).toHaveLength(1);
  });

  it("fails terms for a term outside the story", () => {
    const bad = {
      ...EN_GOOD,
      terms: [{ term: "quantum", definition: "A kind of physics." }],
    };
    expect(autoChecks(input(bad)).terms).toHaveLength(1);
  });

  it("fails copy when simple repeats the summary", () => {
    const bad = { ...EN_GOOD, simple: EN_STORY.summary };
    expect(autoChecks(input(bad)).copy).toHaveLength(1);
  });

  it("throws when there is nothing to score", () => {
    expect(() =>
      scoreExplain({ lang: "en", provenance: "prepared", stories: [] })
    ).toThrow(/no stories/);
  });
});
