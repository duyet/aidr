import { describe, expect, it } from "vitest";
import { parsePaperExplainer, readStoredExplainer } from "./paper";
import { type PaperFigure, parsePaperFigure } from "./paper-figure";

const SOURCE = [
  "CausalViT: A Native Causal Vision Encoder at Million-Token Scale",
  "We build a 3:1 hybrid backbone of KDA and MoTA layers, pretrain it on 20B image-text pairs,",
  "and add PatchSelector, which removes 60%-75% of visual tokens and speeds up LLM prefill 2.23x.",
].join(" ");

const FLOW = {
  kind: "flow",
  caption: "How CausalViT turns frames into a short list of visual tokens.",
  stages: [
    [{ id: "frames", label: "Video frames" }],
    [
      {
        id: "kda",
        label: "KDA",
        detail: "Carries long context in a fixed-size state",
      },
      { id: "mota", label: "MoTA", detail: "Looks at recent neighborhoods" },
    ],
    [
      {
        id: "select",
        label: "PatchSelector",
        detail: "Drops 60%-75% of visual tokens",
      },
    ],
  ],
  edges: [
    { from: "frames", to: "kda" },
    { from: "frames", to: "mota" },
    { from: "kda", to: "select" },
    { from: "mota", to: "select" },
  ],
};

const COMPARE = {
  kind: "compare",
  caption: "Full token set against PatchSelector before the LLM.",
  baseline: "All visual tokens",
  method: "PatchSelector",
  rows: [
    {
      aspect: "Tokens kept",
      baseline: "Every token",
      method: "25% to 40% of tokens",
    },
    { aspect: "Prefill", baseline: "Full cost", method: "2.23x faster" },
  ],
};

const EN = {
  tldr: "CausalViT encodes long video with constant history memory.",
  problem: "Vision encoders grow memory with long video.",
  idea: "Mix a fixed-size recurrent state with local attention.",
  steps: [
    "Build the 3:1 hybrid backbone.",
    "Pretrain on 20B image-text pairs.",
  ],
  result: "PatchSelector speeds up LLM prefill 2.23x.",
  limits: "The abstract reports no training cost.",
};

const SOURCE_WITH_KEPT = `${SOURCE} It keeps 25% to 40% of tokens.`;

function figureOf(raw: unknown, lang: "en" | "vi" = "en"): PaperFigure {
  const out = parsePaperFigure(raw, lang);
  if (!out.ok) throw new Error(out.reason);
  return out.figure;
}

describe("paper figure shape", () => {
  it("reads a flow whose arrows each join one stage to the next", () => {
    const figure = figureOf(FLOW);
    expect(figure.kind).toBe("flow");
    if (figure.kind !== "flow") return;
    expect(figure.stages.map((s) => s.map((n) => n.id))).toEqual([
      ["frames"],
      ["kda", "mota"],
      ["select"],
    ]);
    expect(figure.edges).toHaveLength(4);
  });

  it("reads a two-column comparison", () => {
    const figure = figureOf(COMPARE);
    expect(figure.kind === "compare" && figure.rows.length).toBe(2);
  });

  it("rejects an arrow that skips a stage, since neither renderer can draw it", () => {
    const skip = {
      ...FLOW,
      edges: [...FLOW.edges, { from: "frames", to: "select" }],
    };
    expect(parsePaperFigure(skip, "en")).toEqual({
      ok: false,
      reason: "edge must join one stage to the next",
    });
  });

  it("rejects a box no arrow reaches, an unknown id and raw markup in place of data", () => {
    const orphan = {
      ...FLOW,
      stages: [
        ...FLOW.stages.slice(0, 2),
        [...FLOW.stages[2], { id: "lost", label: "Lost" }],
      ],
    };
    expect(parsePaperFigure(orphan, "en").ok).toBe(false);
    const unknown = { ...FLOW, edges: [{ from: "frames", to: "nowhere" }] };
    expect(parsePaperFigure(unknown, "en").ok).toBe(false);
    expect(parsePaperFigure("<svg><rect/></svg>", "en").ok).toBe(false);
    expect(parsePaperFigure({ ...FLOW, kind: "svg" }, "en")).toEqual({
      ok: false,
      reason: "kind",
    });
  });

  it("rejects two rows on the same aspect, which both renderers key rows by", () => {
    const twice = { ...COMPARE, rows: [COMPARE.rows[0], COMPARE.rows[0]] };
    expect(parsePaperFigure(twice, "en")).toEqual({
      ok: false,
      reason: "duplicate aspect",
    });
  });

  it("caps sizes, with a quarter more room for Vietnamese", () => {
    const long = { ...COMPARE, baseline: "x".repeat(45) };
    expect(parsePaperFigure(long, "en").ok).toBe(false);
    expect(parsePaperFigure(long, "vi").ok).toBe(true);
    const wide = {
      ...FLOW,
      stages: [
        FLOW.stages[0],
        [1, 2, 3, 4].map((i) => ({ id: `n${i}`, label: "N" })),
      ],
    };
    expect(parsePaperFigure(wide, "en")).toEqual({
      ok: false,
      reason: "stage size",
    });
  });
});

describe("figure inside the explainer", () => {
  it("keeps a figure whose numbers all come from the abstract", () => {
    const out = parsePaperExplainer({ ...EN, figure: FLOW }, "en", SOURCE);
    expect(out.ok && out.explainer.figure?.kind).toBe("flow");
  });

  it("drops a figure with a number the abstract never states, and keeps the explainer", () => {
    const out = parsePaperExplainer({ ...EN, figure: COMPARE }, "en", SOURCE);
    expect(out).toMatchObject({
      ok: true,
      figureRejected: "figure number not in source: 25",
    });
    expect(out.ok && out.explainer.figure).toBeUndefined();
    const sourced = parsePaperExplainer(
      { ...EN, figure: COMPARE },
      "en",
      SOURCE_WITH_KEPT
    );
    expect(sourced.ok && sourced.explainer.figure?.kind).toBe("compare");
  });

  it("drops a Vietnamese figure written in English", () => {
    const vi = {
      tldr: "CausalViT mã hóa video dài với bộ nhớ lịch sử cố định.",
      problem: "Bộ mã hóa thị giác tốn thêm bộ nhớ khi video dài ra.",
      idea: "Kết hợp trạng thái hồi quy cố định với chú ý cục bộ.",
      steps: [
        "Xây backbone lai tỷ lệ 3:1.",
        "Huấn luyện trước trên 20B cặp ảnh-văn bản.",
      ],
      result: "PatchSelector tăng tốc LLM prefill 2,23 lần.",
      limits: "Tóm tắt không nêu chi phí huấn luyện.",
      figure: FLOW,
    };
    const out = parsePaperExplainer(vi, "vi", SOURCE);
    expect(out).toMatchObject({
      ok: true,
      figureRejected: "figure not Vietnamese",
    });
  });

  it("still accepts an explainer with no figure, and logs that it had none", () => {
    expect(parsePaperExplainer(EN, "en", SOURCE)).toEqual({
      ok: true,
      explainer: EN,
      figureRejected: "figure missing",
    });
  });
});

describe("stored explainers", () => {
  it("reads rows written before figures existed", () => {
    const stored = readStoredExplainer(JSON.stringify(EN), "en");
    expect(stored).toEqual(EN);
  });

  it("serves a stored figure, and leaves out one that no longer parses without losing the text", () => {
    expect(
      readStoredExplainer(JSON.stringify({ ...EN, figure: FLOW }), "en")?.figure
        ?.kind
    ).toBe("flow");
    const broken = readStoredExplainer(
      JSON.stringify({ ...EN, figure: { kind: "flow" }, extra: 1 }),
      "en"
    );
    expect(broken).toEqual(EN);
  });
});
