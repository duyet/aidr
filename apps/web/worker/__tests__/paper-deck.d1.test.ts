/**
 * The `paper-deck` step over a real D1 database: it writes the top paper's
 * English deck, keeps Vietnamese empty when its checks fail so /papers shows
 * "no Vietnamese yet" and never the English deck, writes nothing on a replay
 * or a dry run, and stays inside its allowance.
 */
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
import fixture from "../../src/components/papers/__fixtures__/decks.json";
import { loadPaperBoard } from "../../src/lib/paper-board-queries.js";
import type { Deck } from "../../src/lib/paper-deck.js";
import {
  type DeckRun,
  writeEnglishDeck,
  writeVietnameseDeck,
} from "../papers/deck.js";
import { DECK_RETRY_SEC, runPaperDecks } from "../papers/deck-step.js";
import { readFulltext } from "../papers/dossier.js";
import { type FindingRun, writeFindings } from "../papers/finding.js";
import type { Env } from "../types.js";

vi.mock("../papers/deck.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../papers/deck.js")>()),
  writeEnglishDeck: vi.fn(),
  writeVietnameseDeck: vi.fn(),
}));
vi.mock("../papers/dossier.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../papers/dossier.js")>()),
  readFulltext: vi.fn(),
}));
vi.mock("../papers/finding.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../papers/finding.js")>()),
  writeFindings: vi.fn(),
}));
const findings = vi.mocked(writeFindings);
const writeEn = vi.mocked(writeEnglishDeck);
const writeVi = vi.mocked(writeVietnameseDeck);
const fulltext = vi.mocked(readFulltext);

const ROOT = path.resolve(__dirname, "../..");
const MIGRATIONS = [
  "0001_init.sql",
  "0002_item_sources.sql",
  "0005_duplicate_of.sql",
  "0089_paper_of_day.sql",
  "0090_model_releases.sql",
  "0098_papers.sql",
  "0099_model_release_benchmarks.sql",
  "0101_model_release_history.sql",
  "0104_paper_sources.sql",
  "0108_paper_thumbnails.sql",
  "0109_paper_trend_days.sql",
];
const NOW = Date.parse("2026-12-14T09:00:00Z");
const EN = fixture["2612.11844"].en as unknown as Deck;
const VI = fixture["2612.11844"].vi as unknown as Deck;

const run = (deck: Deck | null, tokens = 9_000): DeckRun => ({
  deck,
  attempts: [
    {
      ok: deck !== null,
      reasons: deck ? [] : ["slide 2 lede stutter: doubled word"],
      error: null,
      model: "openai/gpt-6-luna",
      promptTokens: tokens - 2_000,
      completionTokens: 2_000,
      hitMaxTokens: false,
      ms: 1,
      rejected: null,
    },
  ],
});

const NO_FINDING: FindingRun = {
  findings: null,
  none: false,
  calls: 2,
  tokens: 100,
  model: "openai/gpt-6-luna",
  reason: "a quote is not in the paper",
};
const FOUND: FindingRun = {
  ...NO_FINDING,
  reason: null,
  findings: {
    en: {
      kind: "bars",
      title: "It makes fewer errors",
      caption: "Shorter is better.",
      y: { label: "Errors", unit: "%" },
      bars: [
        { label: "This paper", value: 4.05, main: true },
        { label: "Before", value: 16.3 },
      ],
    },
    vi: {
      kind: "bars",
      title: "Ít lỗi hơn",
      caption: "Càng ngắn càng tốt.",
      y: { label: "Lỗi", unit: "%" },
      bars: [
        { label: "Bài này", value: 4.05, main: true },
        { label: "Trước đây", value: 16.3 },
      ],
    },
  },
};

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
let db: D1Database;
let env: Env;

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "paper-deck-d1",
    workers: [
      {
        config: {
          name: "paper-deck-d1",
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
  db = (await mf.getD1Database("DB")) as unknown as D1Database;
  env = { DB: db } as unknown as Env;
});
afterAll(async () => {
  await mf.dispose();
});

async function paper(
  id: string,
  upvotes: number,
  dossier: boolean,
  fulltextVia: "fetch" | "firecrawl" = "fetch"
) {
  await db
    .prepare(
      `INSERT INTO papers (paper_id, title, authors, listed_on, hf_listed_on, upvotes, first_seen_at, updated_at, dossier_at)
       VALUES (?, ?, '["A. Author"]', '2026-12-13', '2026-12-13', ?, 0, 0, ?)`
    )
    .bind(id, `Paper ${id}`, upvotes, dossier ? 1 : null)
    .run();
  if (!dossier) return;
  const source = (kind: string, facts: unknown, via = "fetch") =>
    db
      .prepare(
        `INSERT INTO paper_sources (paper_id, kind, url, via, status, facts, fetched_at)
         VALUES (?, ?, ?, ?, 200, ?, 0)`
      )
      .bind(
        id,
        kind,
        `https://example.org/${kind}/${id}`,
        via,
        JSON.stringify(facts)
      )
      .run();
  await source("hf", {
    kind: "hf",
    abstract: "An abstract.",
    aiSummary: "A summary.",
    keywords: ["k"],
  });
  await source(
    "fulltext",
    { kind: "fulltext", sha256: "x", chars: 9 },
    fulltextVia
  );
}

const rows = async () =>
  (
    await db
      .prepare(
        "SELECT paper_id, lang, deck IS NOT NULL AS has_deck, attempts, reject_reason FROM paper_decks ORDER BY paper_id, lang"
      )
      .all()
  ).results;

beforeEach(async () => {
  writeEn.mockReset().mockResolvedValue(run(EN));
  writeVi.mockReset().mockResolvedValue(run(null));
  findings.mockReset().mockResolvedValue(NO_FINDING);
  // One arXiv request out of the budget it is given, as the real read takes.
  fulltext.mockReset().mockImplementation(async (_id, ctx) => {
    ctx.budget.take();
    return {
      ok: true,
      status: 200,
      read: {
        url: "https://arxiv.org/html/x",
        via: "fetch",
        text: { sections: [{ heading: "Method", text: "How." }], captions: [] },
      },
    };
  });
  for (const t of [
    "paper_trend_days",
    "paper_decks",
    "paper_sources",
    "paper_models",
    "paper_stories",
    "papers",
    "model_releases",
    "item_sources",
    "items",
    "paper_of_day",
    "sources",
  ])
    await db.prepare(`DROP TABLE IF EXISTS ${t}`).run();
  for (const name of MIGRATIONS)
    for (const sql of statements(
      readFileSync(path.join(ROOT, "migrations", name), "utf8")
    ))
      await db.prepare(sql).run();
});

describe("paper-deck step", () => {
  it("decks the top paper with a dossier; a Vietnamese deck that fails its checks leaves the page saying no Vietnamese yet", async () => {
    await paper("2612.00001", 300, false);
    await paper("2612.00002", 200, true);
    await paper("2612.00003", 100, true);
    const r = await runPaperDecks(env, NOW, { subrequestsLeft: 24 });

    expect(r.langs.map((l) => [l.paperId, l.lang, l.ok])).toEqual([
      ["2612.00002", "en", true],
      ["2612.00002", "vi", false],
    ]);
    expect(writeVi.mock.calls[0][2]).toBe(EN);
    expect(writeEn.mock.calls[0][1].fulltext?.sections).toHaveLength(1);
    expect(r.subrequests).toBe(1);
    expect(await rows()).toEqual([
      {
        paper_id: "2612.00002",
        lang: "en",
        has_deck: 1,
        attempts: 1,
        reject_reason: null,
      },
      {
        paper_id: "2612.00002",
        lang: "vi",
        has_deck: 0,
        attempts: 1,
        reject_reason: "1: slide 2 lede stutter: doubled word",
      },
    ]);

    const en = await loadPaperBoard(db as never, "en", NOW);
    const vi = await loadPaperBoard(db as never, "vi", NOW);
    const card = (b: typeof en) =>
      b.cards.find((c) => c.paper_id === "2612.00002");
    expect(card(en)?.deck).toEqual(EN);
    expect(card(vi)?.deck).toBeNull();
    expect(card(vi)?.deck_elsewhere).toBe(true);
  });

  it("writes nothing and calls no model when the run is replayed", async () => {
    await paper("2612.00002", 200, true);
    await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
    const before = await rows();
    writeEn.mockClear();
    writeVi.mockClear();
    const again = await runPaperDecks(env, NOW + 60_000, {
      subrequestsLeft: 24,
    });
    expect(again.langs).toEqual([]);
    expect(writeEn).not.toHaveBeenCalled();
    expect(writeVi).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  });

  it("retries Vietnamese after 6 hours from the stored English deck, and never replaces a stored deck", async () => {
    await paper("2612.00002", 200, true);
    await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
    writeEn.mockClear();
    writeVi.mockResolvedValue(run(VI));
    const later = NOW + (DECK_RETRY_SEC + 1) * 1000;
    const r = await runPaperDecks(env, later, { subrequestsLeft: 24 });
    expect(r.langs.map((l) => [l.lang, l.ok, l.written])).toEqual([
      ["vi", true, 1],
    ]);
    expect(writeEn).not.toHaveBeenCalled();
    expect(writeVi.mock.calls[0][2]).toEqual(EN);
    expect((await rows()).map((x) => [x.lang, x.has_deck, x.attempts])).toEqual(
      [
        ["en", 1, 1],
        ["vi", 1, 2],
      ]
    );
  });

  it("stores the finding once and shows it in both languages, also with no Vietnamese deck", async () => {
    await paper("2612.00002", 200, true);
    findings.mockResolvedValue(FOUND);
    const r = await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
    expect(r.finding).toMatchObject({ paperId: "2612.00002", kind: "bars" });
    // The deck's own full text is reused.
    expect(r.subrequests).toBe(1);
    for (const lang of ["en", "vi"] as const) {
      const board = await loadPaperBoard(db as never, lang, NOW);
      const card = board.cards.find((c) => c.paper_id === "2612.00002");
      expect(card?.finding).toEqual(FOUND.findings?.[lang]);
      if (lang === "en") expect(card?.deck).toEqual(EN);
    }
    const again = await runPaperDecks(env, NOW + 60_000, {
      subrequestsLeft: 24,
    });
    expect(again.finding).toBeNull();
    expect(findings).toHaveBeenCalledTimes(1);
  });

  it("reads the Paper of the day first, also when 8 papers rank above it", async () => {
    for (let i = 1; i <= 9; i++) await paper(`2612.0000${i}`, 1000 - i, true);
    await db
      .prepare(
        `INSERT INTO paper_of_day (date, item_id, paper_id, title, paper_url, abstract, created_at, updated_at)
         VALUES ('2026-12-14', 'i9', '2612.00009', 'Paper 9', 'https://arxiv.org/abs/2612.00009', 'What it does.', 1, 1)`
      )
      .run();
    findings.mockResolvedValue(FOUND);
    const r = await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
    expect(r.pool).toBe(9);
    expect(r.langs[0].paperId).toBe("2612.00009");
    expect(r.finding?.paperId).toBe("2612.00009");
  });

  it("tries a failed finding on two runs, and one with no number to show on one", async () => {
    await paper("2612.00002", 200, true);
    for (const minutes of [0, 30, 60])
      await runPaperDecks(env, NOW + minutes * 60_000, { subrequestsLeft: 24 });
    expect(findings).toHaveBeenCalledTimes(2);

    await db.prepare("DELETE FROM paper_decks").run();
    findings.mockClear().mockResolvedValue({ ...NO_FINDING, none: true });
    for (const minutes of [0, 30])
      await runPaperDecks(env, NOW + minutes * 60_000, { subrequestsLeft: 24 });
    expect(findings).toHaveBeenCalledTimes(1);
  });

  it("writes nothing in a dry run", async () => {
    await paper("2612.00002", 200, true);
    const r = await runPaperDecks(env, NOW, {
      subrequestsLeft: 24,
      dryRun: true,
    });
    expect(r.langs.map((l) => [l.lang, l.written])).toEqual([
      ["en", 0],
      ["vi", 0],
    ]);
    expect(await rows()).toEqual([]);
  });

  it("stays inside its allowance: one paper a run, the token budget and the dossier's requests", async () => {
    await paper("2612.00002", 200, true);
    await paper("2612.00003", 100, true);

    writeEn.mockResolvedValue(run(EN, 30_000));
    const tight = await runPaperDecks(env, NOW, {
      subrequestsLeft: 24,
      dryRun: true,
    });
    expect(tight.langs.map((l) => [l.paperId, l.lang])).toEqual([
      ["2612.00002", "en"],
    ]);
    expect(tight.notes).toContain(
      "2612.00002 vi left for the next run: token budget spent"
    );
    expect(tight.notes).toContain("1 due papers left for later runs");

    writeEn.mockClear();
    const spent = await runPaperDecks(env, NOW, { subrequestsLeft: 0 });
    expect(writeEn).not.toHaveBeenCalled();
    expect(spent.notes).toContain(
      "2612.00002 left for the next run: request budget spent"
    );
    expect(await rows()).toEqual([]);
  });

  it("counts a full text that cannot be read as a try, so a missing page is not fetched every run", async () => {
    await paper("2612.00002", 200, true);
    fulltext.mockResolvedValue({ ok: false, reason: "http", status: 404 });
    await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
    expect(writeEn).not.toHaveBeenCalled();
    expect(await rows()).toEqual([
      {
        paper_id: "2612.00002",
        lang: "en",
        has_deck: 0,
        attempts: 1,
        reject_reason: "full text: http 404",
      },
    ]);
  });

  describe("a dossier that read the PDF through Firecrawl", () => {
    const FIGURE = "https://arxiv.org/html/2612.00002v1/x1.png";

    it("gets the arXiv full text, and the paper gets its figure", async () => {
      await paper("2612.00002", 200, true, "firecrawl");
      fulltext.mockImplementation(async (_id, ctx) => {
        ctx.budget.take();
        return {
          ok: true,
          status: 200,
          read: {
            url: "https://arxiv.org/html/x",
            via: "fetch",
            text: {
              sections: [{ heading: "Method", text: "How." }],
              captions: [],
              figure: FIGURE,
            },
          },
        };
      });
      const r = await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
      expect(r.subrequests).toBe(1);
      expect(writeEn.mock.calls[0][1].fulltext?.sections).toHaveLength(1);
      expect(
        await db
          .prepare(
            "SELECT thumbnail_url, thumbnail_source FROM papers WHERE paper_id = '2612.00002'"
          )
          .first()
      ).toEqual({ thumbnail_url: FIGURE, thumbnail_source: "figure" });
    });

    it("is written from the summaries when arXiv has no HTML", async () => {
      await paper("2612.00002", 200, true, "firecrawl");
      fulltext.mockResolvedValue({ ok: false, reason: "http", status: 404 });
      const r = await runPaperDecks(env, NOW, { subrequestsLeft: 24 });
      expect(writeEn.mock.calls[0][1].fulltext).toBeNull();
      expect(r.langs[0]).toMatchObject({ lang: "en", ok: true });
      expect(r.notes).toContain(
        "2612.00002 full text: http 404, written from summaries"
      );
    });
  });
});
