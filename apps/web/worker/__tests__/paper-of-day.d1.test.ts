import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Env } from "../types.js";

const llm = vi.hoisted(() => ({ content: "", calls: 0 }));
const hf = vi.hoisted(() => ({ body: [] as unknown[] }));

vi.mock("../llm/call.js", () => ({
  callAnyrouter: vi.fn(
    async (
      _env: unknown,
      _messages: unknown,
      opts: { accept?: (raw: string) => boolean | string }
    ) => {
      llm.calls++;
      if (opts.accept && opts.accept(llm.content) !== true)
        throw new Error("bad_output");
      return { content: llm.content, tokens: 900 };
    }
  ),
}));
vi.mock("../translation-knowledge.js", () => ({
  viSystemPrompt: vi.fn(async (_env: unknown, base: string) => base),
}));
vi.mock("../sources/http.js", async (original) => ({
  ...(await original<typeof import("../sources/http.js")>()),
  fetchSourceJson: vi.fn(async () => hf.body),
}));

const { ensurePaperOfDay, loadPaperCandidates } = await import(
  "../paper-of-day.js"
);
const { fetchSourceJson } = await import("../sources/http.js");

const MIGRATIONS = [
  "0001_init.sql",
  "0005_duplicate_of.sql",
  "0048_items_read_indexes.sql",
  "0049_item_votes.sql",
  "0089_paper_of_day.sql",
  "0124_paper_copy_tries.sql",
];

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const env = () =>
  ({ DB: db, ANYROUTER_TLDR_MODEL: "test/model" }) as unknown as Env;

const DAY = "2026-12-12";
const IN_WINDOW = Date.parse("2026-12-11T06:00:00Z") / 1000;
const BUILD_AT = Date.parse("2026-12-12T01:00:00Z");
const ABSTRACT =
  "We introduce Tiny Recursive Model, a 7M parameter network that solves hard puzzles by refining its own answer. " +
  "Instead of growing depth, the same 2-layer network is applied again and again to a latent answer. " +
  "On ARC-AGI-1 it reaches 45% test accuracy, above much larger language models, and on Sudoku-Extreme it reaches 87%. " +
  "We study why recursion helps and find that deep supervision matters most.";

const EXPLAINER_EN = {
  tldr: "A 7M parameter recursive network beats much larger models on ARC-AGI-1.",
  problem: "Large language models still fail hard puzzles such as ARC-AGI-1.",
  idea: "Apply one small network many times to refine an answer instead of making it deeper.",
  steps: [
    "Start from a latent answer.",
    "Refine it with the same 2-layer network.",
    "Repeat with deep supervision.",
  ],
  result: "It reaches 45% on ARC-AGI-1 and 87% on Sudoku-Extreme.",
  limits: "The abstract reports no training cost.",
};
const EXPLAINER_VI = {
  tldr: "Mạng đệ quy 7M tham số vượt các model lớn hơn nhiều trên ARC-AGI-1.",
  problem: "Các model ngôn ngữ lớn vẫn thất bại với câu đố khó như ARC-AGI-1.",
  idea: "Dùng lại một mạng nhỏ nhiều lần để tinh chỉnh câu trả lời thay vì làm mạng sâu hơn.",
  steps: [
    "Bắt đầu từ một câu trả lời ẩn.",
    "Tinh chỉnh bằng cùng mạng 2 lớp.",
    "Lặp lại với giám sát sâu.",
  ],
  result: "Model đạt 45% trên ARC-AGI-1 và 87% trên Sudoku-Extreme.",
  limits: "Phần tóm tắt không nêu chi phí huấn luyện.",
};

async function insertItem(row: {
  id: string;
  source_id: string;
  url: string;
  title: string;
  summary?: string;
  importance?: number;
  points?: number;
  status?: string;
  duplicate_of?: string;
  published_at?: number;
}) {
  await db
    .prepare(
      `INSERT INTO items (id, source_id, url, title, summary, published_at, fetched_at,
         points, llm_importance, llm_quality, category, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 7, 'Research', ?)`
    )
    .bind(
      row.id,
      row.source_id,
      row.url,
      row.title,
      row.summary ?? null,
      row.published_at ?? IN_WINDOW,
      row.published_at ?? IN_WINDOW,
      row.points ?? 0,
      row.importance ?? 6,
      row.status ?? "published"
    )
    .run();
  if (row.duplicate_of) {
    await db
      .prepare("UPDATE items SET duplicate_of = ? WHERE id = ?")
      .bind(row.duplicate_of, row.id)
      .run();
  }
}

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "paper-of-day-d1",
    workers: [
      {
        config: {
          name: "paper-of-day-d1",
          compatibilityDate: "2026-09-25",
          manifest: {
            mainModule: "main.mjs",
            modules: {
              "main.mjs": {
                type: "esm",
                contents: "export default { fetch: () => new Response('ok') };",
              },
            },
          },
          env: { DB: { type: "d1" } },
        },
      },
    ],
  });
  db = await mf.getD1Database("DB");
  const dir = path.resolve(import.meta.dirname, "../../migrations");
  for (const name of MIGRATIONS)
    for (const sql of statements(readFileSync(path.join(dir, name), "utf8")))
      await db.prepare(sql).run();

  await insertItem({
    id: "a-hf",
    source_id: "hf-papers",
    url: "https://huggingface.co/papers/2612.00001",
    title: "Tiny Recursive Model",
    summary: ABSTRACT.slice(0, 380),
    importance: 6.7333,
  });
  await insertItem({
    id: "b-news",
    source_id: "hn",
    url: "https://openai.com/x",
    title: "Big launch",
    importance: 9,
    points: 500,
  });
  await insertItem({
    id: "c-blog",
    source_id: "openai",
    url: "https://openai.com/research/y",
    title: "Paper Y",
    importance: 5,
  });
  await insertItem({
    id: "c-arxiv",
    source_id: "arxiv-research",
    url: "https://arxiv.org/abs/2612.00002",
    title: "Paper Y",
    summary: "arXiv:2612.00002v1 Announce Type: new Abstract: Short.",
    status: "merged",
    duplicate_of: "c-blog",
  });
  await insertItem({
    id: "d-old",
    source_id: "hf-papers",
    url: "https://huggingface.co/papers/2612.00003",
    title: "Old paper",
    importance: 10,
    published_at: IN_WINDOW - 6 * 86_400,
  });
}, 120_000);
afterAll(() => mf?.dispose());

beforeEach(() => {
  llm.calls = 0;
  hf.body = [
    {
      paper: {
        id: "2612.00001",
        upvotes: 120,
        summary: ABSTRACT,
        authors: [{ name: "A. Author" }],
      },
    },
  ];
});

describe("paper of the day", () => {
  it("keeps only paper stories of the window, including a merged arXiv row", async () => {
    const ids = (await loadPaperCandidates(env(), DAY)).map((c) => c.id).sort();
    expect(ids).toEqual(["a-hf", "c-blog"]);
  });

  it("freezes the pick but stores no explainer with a number the abstract lacks", async () => {
    llm.content = JSON.stringify({
      en: { ...EXPLAINER_EN, result: "It reaches 99% on ARC-AGI-1." },
      vi: EXPLAINER_VI,
    });
    const run = await ensurePaperOfDay(env(), BUILD_AT);
    expect(run.date).toBe(DAY);
    const row = await db
      .prepare("SELECT * FROM paper_of_day WHERE date = ?")
      .bind(DAY)
      .first<Record<string, string | null>>();
    expect(row?.item_id).toBe("a-hf");
    expect(row?.paper_url).toBe("https://arxiv.org/abs/2612.00001");
    expect(row?.abstract).toBe(ABSTRACT);
    expect(JSON.parse(row?.signals ?? "{}")).toMatchObject({
      upvotes: 120,
      importance: 6.7,
    });
    expect(row?.explainer_en).toBeNull();
    expect(JSON.parse(row?.explainer_vi ?? "null")).toEqual(EXPLAINER_VI);
  });

  it("waits 6 hours before asking the model again", async () => {
    const run = await ensurePaperOfDay(env(), BUILD_AT + 1_800_000);
    expect(run.reason).toBe("incomplete, retried recently");
    expect(llm.calls).toBe(0);
  });

  it("fills both languages on the retry and keeps the same paper, storing only the figure that passes", async () => {
    const figure = {
      kind: "flow",
      caption: "One small network refines its own answer.",
      stages: [
        [{ id: "guess", label: "Latent answer" }],
        [
          {
            id: "net",
            label: "2-layer network",
            detail: "Applied again and again",
          },
        ],
        [{ id: "out", label: "Answer" }],
      ],
      edges: [
        { from: "guess", to: "net" },
        { from: "net", to: "out" },
      ],
    };
    const unsourced = {
      ...figure,
      caption: "Một mạng nhỏ tinh chỉnh câu trả lời qua 99 vòng.",
    };
    llm.content = JSON.stringify({
      en: { ...EXPLAINER_EN, figure },
      vi: { ...EXPLAINER_VI, figure: unsourced },
    });
    const run = await ensurePaperOfDay(env(), BUILD_AT + 7 * 3_600_000);
    expect(run.generated).toBe(true);
    expect(run.reason).toContain("vi: figure number not in source: 99");
    const row = await db
      .prepare("SELECT * FROM paper_of_day WHERE date = ?")
      .bind(DAY)
      .first<Record<string, string>>();
    expect(row?.item_id).toBe("a-hf");
    expect(JSON.parse(row?.explainer_en ?? "null")).toEqual({
      ...EXPLAINER_EN,
      figure,
    });
    expect(JSON.parse(row?.explainer_vi ?? "null")).toEqual(EXPLAINER_VI);
  });

  it("costs no model call once the date is written", async () => {
    const run = await ensurePaperOfDay(env(), BUILD_AT + 20 * 3_600_000);
    expect(run.reason).toBe("already written");
    expect(llm.calls).toBe(0);
  });

  it("never picks the same paper on a later date", async () => {
    await db
      .prepare(
        "UPDATE items SET published_at = ? WHERE id IN ('a-hf', 'c-blog')"
      )
      .bind(IN_WINDOW + 86_400)
      .run();
    llm.content = JSON.stringify({ en: EXPLAINER_EN, vi: EXPLAINER_VI });
    const run = await ensurePaperOfDay(env(), BUILD_AT + 86_400_000);
    expect(run.date).toBe("2026-12-13");
    const row = await db
      .prepare(
        "SELECT item_id, explainer_en FROM paper_of_day WHERE date = '2026-12-13'"
      )
      .first<{ item_id: string; explainer_en: string | null }>();
    expect(row?.item_id).toBe("c-blog");
    expect(row?.explainer_en).toBeNull();
  });
});

describe("paper of the day over a weekend", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  const FRI = at("2026-12-18T06:00:00Z");
  const MON = at("2026-12-21T00:10:00Z");
  const paper = (id: string, n: number, importance: number, when: number) =>
    insertItem({
      id,
      source_id: "hf-papers",
      url: `https://huggingface.co/papers/2612.2000${n}`,
      title: `Weekend paper ${id}`,
      summary: ABSTRACT,
      importance,
      published_at: when,
    });
  const rowFor = (date: string) =>
    db
      .prepare("SELECT item_id FROM paper_of_day WHERE date = ?")
      .bind(date)
      .first<{ item_id: string }>();

  beforeAll(async () => {
    await db.prepare("DELETE FROM paper_of_day").run();
    await db.prepare("DELETE FROM items").run();
    await paper("fri-1", 1, 9, FRI);
    await paper("fri-2", 2, 8, FRI);
    await paper("fri-3", 3, 7, FRI);
    await paper("fri-4", 4, 6, FRI);
    await paper("mon-1", 5, 10, MON);
  });

  beforeEach(() => {
    hf.body = [];
    llm.content = JSON.stringify({ en: EXPLAINER_EN, vi: EXPLAINER_VI });
  });

  it("gives a day nothing from the window after its own", async () => {
    const run = await ensurePaperOfDay(
      env(),
      at("2026-12-19T01:00:00Z") * 1000
    );
    expect(run.date).toBe("2026-12-19");
    expect(await rowFor("2026-12-18")).toBeNull();
    expect((await rowFor("2026-12-19"))?.item_id).toBe("fri-1");
  });

  it("lets Sunday reuse Friday's batch for the next best paper, listing Friday's upvotes", async () => {
    const run = await ensurePaperOfDay(
      env(),
      at("2026-12-20T01:00:00Z") * 1000
    );
    expect(run.date).toBe("2026-12-20");
    expect((await rowFor("2026-12-20"))?.item_id).toBe("fri-2");
    const url = vi.mocked(fetchSourceJson).mock.calls.at(-1)?.[0];
    expect(url).toContain("date=2026-12-18");
  });

  it("keeps Monday off Monday's own batch and off the picks already made", async () => {
    const run = await ensurePaperOfDay(
      env(),
      at("2026-12-21T01:00:00Z") * 1000
    );
    expect(run.date).toBe("2026-12-21");
    expect((await rowFor("2026-12-21"))?.item_id).toBe("fri-3");
  });

  it("gives Monday's batch to Tuesday", async () => {
    const run = await ensurePaperOfDay(
      env(),
      at("2026-12-22T01:00:00Z") * 1000
    );
    expect(run.date).toBe("2026-12-22");
    expect((await rowFor("2026-12-22"))?.item_id).toBe("mon-1");
  });

  it("never reaches a paper more than 4 days back", async () => {
    const run = await ensurePaperOfDay(
      env(),
      at("2026-12-25T01:00:00Z") * 1000
    );
    expect(run.generated).toBe(false);
    expect(run.reason).toBe("every paper in reach was already picked");
    const { results } = await db
      .prepare("SELECT item_id FROM paper_of_day")
      .all<{ item_id: string }>();
    const ids = results.map((r) => r.item_id);
    expect(ids.sort()).toEqual(["fri-1", "fri-2", "fri-3", "mon-1"]);
  });

  it("gives nothing when no paper lies within 4 days", async () => {
    const run = await ensurePaperOfDay(
      env(),
      at("2026-12-30T01:00:00Z") * 1000
    );
    expect(run.generated).toBe(false);
    expect(run.reason).toBe(
      "no paper stories in the window or the days before it"
    );
  });
});
