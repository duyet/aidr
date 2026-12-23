import { describe, expect, it, vi } from "vitest";
import { callAnyrouter } from "../llm/call.js";
import type { Env } from "../types.js";
import type { DeckInput } from "./deck.js";
import { arxivFullText } from "./dossier-parse.js";
import { buildFindings, checkPick, writeFindings } from "./finding.js";

vi.mock("../llm/call.js", () => ({ callAnyrouter: vi.fn() }));
vi.mock("../translation-knowledge.js", () => ({
  viSystemPrompt: async () => "house style",
}));
const call = vi.mocked(callAnyrouter);

const EVIDENCE = {
  title: "Self-Managing Agent Teams",
  abstract:
    "SMAT solves 73.05% of the tests, against 64.14% for a fixed team of 32, at 43% lower cost.",
  tables:
    "Table 2: Tests passed and cost\nMethod | Passed (%) | Cost (USD)\nSMAT | 73.05 | 1,731\nFixed-32 | 64.14 | 3,051\nSingle | 51.66 | 1,029",
};
const item = (
  name: string,
  y: number,
  x: number,
  row: string,
  main = false
) => ({
  name,
  values: [x, y],
  quotes: [row],
  main,
});
const PICK = {
  finding: "SMAT passes more tests than a fixed team of 32 for less money.",
  finding_quote: "SMAT solves 73.05% of the tests",
  limit: "",
  limit_quote: "",
  kind: "scatter",
  x: "Total cost",
  x_unit: "USD",
  y: "Tests passed",
  y_unit: "%",
  items: [
    item("SMAT", 73.05, 1731, "SMAT | 73.05 | 1,731", true),
    item("Fixed-32", 64.14, 3051, "Fixed-32 | 64.14 | 3,051"),
    item("Single", 51.66, 1029, "Single | 51.66 | 1,029"),
  ],
};
const WORDS = {
  en: {
    title: "A team that runs itself beats a fixed team, for less",
    caption: "Higher and further left is better.",
    x: "Total cost",
    x_unit: "USD",
    y: "Tests passed",
    y_unit: "%",
    names: ["Self-run team", "Fixed team, 32", "One agent"],
  },
  vi: {
    title: "Nhóm agent tự quản giỏi hơn nhóm cố định mà rẻ hơn",
    caption: "Càng cao và càng lệch trái càng tốt.",
    x: "Tổng chi phí",
    x_unit: "USD",
    y: "Bài kiểm tra qua được",
    y_unit: "%",
    names: ["Nhóm tự quản", "Nhóm cố định, 32", "Một agent"],
  },
};
const reasons = (r: { ok: boolean; reasons?: string[] }) =>
  (r.reasons ?? []).join("\n");
const picked = () => {
  const r = checkPick(PICK, EVIDENCE);
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return r.value;
};

describe("the finding's evidence", () => {
  it("accepts numbers whose table row names the item", () => {
    expect(checkPick(PICK, EVIDENCE).ok).toBe(true);
  });

  it("rejects an invented quote", () => {
    const items = [...PICK.items];
    items[2] = item("Single", 51.66, 86.16, "Single | 51.66 | 86.16");
    expect(reasons(checkPick({ ...PICK, items }, EVIDENCE))).toContain(
      "not in the paper"
    );
  });

  it("rejects a real number quoted from another item's row", () => {
    const items = [...PICK.items];
    items[2] = item("Single", 51.66, 3051, "Fixed-32 | 64.14 | 3,051");
    expect(reasons(checkPick({ ...PICK, items }, EVIDENCE))).toContain(
      "no quote holds both 3051 and the name"
    );
  });

  it("finds a name that ends the sentence", () => {
    const quote =
      "54.0% of proof runs improve, against 37.5% for optimization.";
    const bars = {
      ...PICK,
      kind: "bars",
      finding_quote: quote,
      items: ["proof runs", "optimization"].map((name, i) => ({
        name,
        values: [[54, 37.5][i]],
        quotes: [quote],
        main: i === 0,
      })),
    };
    expect(reasons(checkPick(bars, { abstract: quote }))).toBe("");
  });

  it("needs a quote for both counts of a dot picture", () => {
    const evidence = {
      abstract:
        "At least one run improves on the reference in 30 of the 41 problems.",
    };
    const dots = {
      kind: "dots",
      finding: "Agents improve on the reference in most problems.",
      finding_quote: "improves on the reference in 30 of the 41 problems",
      total: 41,
      filled: 30,
      dots_quotes: ["improves on the reference in 30 of the 41 problems"],
      items: [],
    };
    expect(checkPick(dots, evidence).ok).toBe(true);
    expect(reasons(checkPick({ ...dots, filled: 35 }, evidence))).toContain(
      "holds 35"
    );
  });
});

describe("the finding's words", () => {
  it("puts both languages on the same checked numbers", () => {
    const r = buildFindings(WORDS, picked());
    if (!r.ok || r.value.en.kind !== "scatter" || r.value.vi.kind !== "scatter")
      throw new Error(reasons(r));
    expect(r.value.en.points[0]).toEqual({
      label: "Self-run team",
      x: 1731,
      y: 73.05,
      main: true,
    });
    expect(r.value.vi.points.map((p) => [p.x, p.y])).toEqual(
      r.value.en.points.map((p) => [p.x, p.y])
    );
  });

  it("drops the paper's reference numbers from a name", () => {
    const en = {
      ...WORDS.en,
      names: ["Self-run team", "Fixed-32 [ 43 ]", "Single [5, 12]"],
    };
    const r = buildFindings({ ...WORDS, en }, picked());
    if (!r.ok || r.value.en.kind !== "scatter") throw new Error(reasons(r));
    expect(r.value.en.points.map((p) => p.label)).toEqual([
      "Self-run team",
      "Fixed-32",
      "Single",
    ]);
  });

  it("rejects a number no quote states, a colour and a missing name", () => {
    const bad = {
      en: WORDS.en,
      vi: {
        ...WORDS.vi,
        title: "Nhóm tự quản rẻ hơn 61%",
        caption: "Nhìn chấm màu đỏ.",
        names: ["Nhóm tự quản"],
      },
    };
    const text = reasons(buildFindings(bad, picked()));
    expect(text).toContain("vi title states 61");
    expect(text).toContain("vi caption names a colour");
    expect(text).toContain("vi names has 1 entries, needs 3");
  });
});

describe("writeFindings", () => {
  const input: DeckInput = {
    title: EVIDENCE.title,
    abstract: EVIDENCE.abstract,
    hf: null,
    pwc: null,
    x: null,
    fulltext: { sections: [], captions: [], tables: [EVIDENCE.tables] },
  };
  const answer = (v: unknown) =>
    ({
      content: JSON.stringify(v),
      model: "m",
      promptTokens: 10,
      completionTokens: 5,
    }) as never;
  const env = { ANYROUTER_PAPER_DECK_MODEL: "m" } as unknown as Env;

  it("sends a rejected answer back with its reasons, then writes both languages", async () => {
    call
      .mockReset()
      .mockResolvedValueOnce(
        answer({ ...PICK, finding_quote: "made up words" })
      )
      .mockResolvedValueOnce(answer(PICK))
      .mockResolvedValueOnce(answer(WORDS));
    const run = await writeFindings(env, input);
    expect(run.findings?.vi.title).toBe(WORDS.vi.title);
    expect(run).toMatchObject({ calls: 3, tokens: 45, reason: null });
    expect(call.mock.calls[1][1][1].content).toContain("not in the paper");
  });

  it("stops after one call when no number shows a finding", async () => {
    call.mockReset().mockResolvedValue(answer({ kind: "none" }));
    const run = await writeFindings(env, input);
    expect(run).toMatchObject({ findings: null, none: true, calls: 1 });
  });
});

it("reads arXiv tables row by row, with their caption", () => {
  const html = `<section id="S1" class="ltx_section"><h2>1 Results</h2><p class="ltx_p">Text.</p>
    <figure id="S1.T1" class="ltx_table"><figcaption>Table 1: Cost</figcaption><table class="ltx_tabular"><tbody>
    <tr class="ltx_tr"><td>Method</td><td>Cost</td></tr><tr class="ltx_tr"><td>SMAT</td><td>1,731</td></tr></tbody></table></figure></section>`;
  expect(arxivFullText(html).tables).toEqual([
    "Table 1: Cost\nMethod | Cost\nSMAT | 1,731",
  ]);
});
