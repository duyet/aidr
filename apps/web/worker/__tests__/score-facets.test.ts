import { describe, expect, it } from "vitest";
import {
  CHAT_FACET_CONFIDENCE,
  sanitizeScoreResults,
  scoreBatchPrompt,
} from "../llm/score.js";
import {
  jevScoreQuestions,
  scoreJudgmentFromJev,
  scorerFacetsFromJev,
} from "../systemone.js";

const answers = {
  is_ai_tech: { type: "noul" as const, noul: 0.9 },
  importance: { type: "score" as const, score: "6" },
  quality: { type: "score" as const, score: "7" },
  category: { type: "choice" as const, choice: "Models" },
  content_kind: {
    type: "choice" as const,
    choice: "release",
    probabilities: { release: 0.82, research: 0.1 },
  },
  modality: { type: "choice" as const, choice: "none" },
  audience: {
    type: "choice" as const,
    choice: "builder",
    probabilities: [0.1, 0.7, 0.1, 0.1],
  },
};

describe("scorer facets", () => {
  it("asks Jev every facet in one call, each within TypeSafe's 10 options", () => {
    const questions = jevScoreQuestions(["Models", "Research"]);
    for (const id of ["content_kind", "modality", "audience"]) {
      expect(questions[id]?.type, id).toBe("choice");
    }
    for (const [id, q] of Object.entries(questions)) {
      if (q.type !== "choice") continue;
      expect(Object.keys(q.criteria ?? {}).length, id).toBeLessThanOrEqual(10);
    }
  });

  it("reads Jev's choice with its probability and drops none", () => {
    expect(scorerFacetsFromJev(answers)).toEqual({
      kind: { value: "release", p: 0.82 },
      audience: { value: "builder", p: 0.7 },
    });
    expect(
      scoreJudgmentFromJev(answers, ["Models", "Research"])?.facets?.kind
    ).toEqual({ value: "release", p: 0.82 });
  });

  it("keeps Jev's facets through the shared sanitizer", () => {
    const judgment = scoreJudgmentFromJev(answers, ["Models", "Research"]);
    const [row] = sanitizeScoreResults(
      [{ i: 0, ...judgment }],
      [{ i: 0, title: "t", source: "s" }],
      0
    );
    expect(row.facets?.kind).toEqual({ value: "release", p: 0.82 });
  });

  it("asks the chat rubric for the same fields and stores its answers at a fixed confidence", () => {
    const prompt = scoreBatchPrompt([{ i: 0, title: "t", source: "s" }]);
    expect(prompt).toContain('"kind":"release"');
    expect(prompt).toContain("- open-source:");
    const [row] = sanitizeScoreResults(
      [
        {
          i: 0,
          relevance: 0.9,
          importance: 6,
          quality: 6,
          category: "Tools",
          tags: ["cursor"],
          kind: "How-To",
          modality: "coding",
          audience: "none",
        },
      ],
      [{ i: 0, title: "t", source: "s" }],
      0
    );
    expect(row.facets).toEqual({
      kind: { value: "tutorial", p: CHAT_FACET_CONFIDENCE },
      modality: { value: "code", p: CHAT_FACET_CONFIDENCE },
    });
  });
});
