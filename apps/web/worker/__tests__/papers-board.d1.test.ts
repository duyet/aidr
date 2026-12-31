/**
 * The /papers board and the lead-figure API field over a real D1 database:
 * each language reads its own deck and never the other, the card leads with
 * the deck's results chart, and the trend points are the stored days only.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fixture from "../../src/components/papers/__fixtures__/decks.json";
import {
  loadPaperBoard,
  loadPaperDay,
  loadPaperPageIds,
  loadRankedPaper,
} from "../../src/lib/paper-board-queries.js";
import { listPapers } from "../../src/lib/paper-queries.js";

const ROOT = path.resolve(__dirname, "../..");
const MIGRATIONS = [
  "0001_init.sql",
  "0002_item_sources.sql",
  "0005_duplicate_of.sql",
  "0006_item_content.sql",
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
const EN = fixture["2612.11844"].en;
const VI = fixture["2612.11844"].vi;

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

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "papers-board-d1",
    workers: [
      {
        config: {
          name: "papers-board-d1",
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
});
afterAll(async () => {
  await mf.dispose();
});

const paper = (id: string, listedOn: string, upvotes: number) =>
  db
    .prepare(
      `INSERT INTO papers (paper_id, title, authors, listed_on, hf_listed_on, upvotes, first_seen_at, updated_at, dossier_at)
       VALUES (?, ?, '["A. Author"]', ?, ?, ?, 0, 0, ?)`
    )
    .bind(
      id,
      `Paper ${id}: a title`,
      listedOn,
      listedOn,
      upvotes,
      id === "2612.11844" ? 1 : null
    )
    .run();
const deck = (id: string, lang: string, body: unknown) =>
  db
    .prepare(
      "INSERT INTO paper_decks (paper_id, lang, deck, attempts, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)"
    )
    .bind(id, lang, body === null ? null : JSON.stringify(body))
    .run();
const trend = (id: string, day: string, rank: number) =>
  db
    .prepare(
      "INSERT INTO paper_trend_days (paper_id, day, score, rank) VALUES (?, ?, 1, ?)"
    )
    .bind(id, day, rank)
    .run();

beforeEach(async () => {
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
    "translations",
    "sources",
  ])
    await db.prepare(`DROP TABLE IF EXISTS ${t}`).run();
  for (const name of MIGRATIONS)
    for (const sql of statements(
      readFileSync(path.join(ROOT, "migrations", name), "utf8")
    ))
      await db.prepare(sql).run();
  await paper("2612.11844", "2026-12-12", 194);
  await paper("2612.00002", "2026-12-13", 50);
  await paper("2612.00003", "2026-12-13", 40);
  await deck("2612.11844", "en", EN);
  await deck("2612.00002", "en", EN);
  await deck("2612.00002", "vi", VI);
  await deck("2612.00003", "vi", null);
  await db
    .prepare(
      `INSERT INTO paper_of_day (date, item_id, paper_id, title, authors, paper_url, abstract, signals, created_at, updated_at)
       VALUES ('2026-12-14', 'item1', '2612.11844', 'Coding2Anything', '[]', 'https://arxiv.org/abs/2612.11844', 'abs', '{}', 0, 0)`
    )
    .run();
  await db
    .prepare(
      `INSERT INTO paper_sources (paper_id, kind, url, via, status, facts, fetched_at)
       VALUES ('2612.11844', 'pwc', 'https://paperswithcode.co/x', 'fetch', 200, ?, 0)`
    )
    .bind(
      JSON.stringify({
        kind: "pwc",
        methods: [
          {
            slug: "ppo",
            name: "PPO",
            kind: "method",
            trendScore: null,
            originPaper: "1707.06347",
          },
          {
            slug: "x",
            name: "No origin",
            kind: "method",
            trendScore: null,
            originPaper: null,
          },
        ],
        tasks: [{ slug: "t", name: "T" }],
        modelRepos: ["org/model"],
      })
    )
    .run();
});

describe("lead_figure on /api/papers", () => {
  it("carries the deck's results chart per language, null where that language has no deck", async () => {
    const [pick] = await listPapers(db as never, 1);
    expect(pick.lead_figure.en).toEqual(
      EN.slides.find((s) => s.visual.kind === "bars")?.visual
    );
    expect(pick.lead_figure.vi).toBeNull();
  });

  it("returns the stored abstract on the same payload as the explainers", async () => {
    const [pick] = await listPapers(db as never, 1);
    expect(pick.abstract).toBe("abs");
    expect(pick).toHaveProperty("explainer_en");
    expect(pick).toHaveProperty("explainer_vi");
  });
});

describe("loadPaperBoard", () => {
  it("ranks by the newest stored trend day and keeps the pick out of the list", async () => {
    await trend("2612.00003", "2026-12-14", 1);
    await trend("2612.00002", "2026-12-14", 2);
    await trend("2612.11844", "2026-12-14", 3);
    await trend("2612.00002", "2026-12-12", 9);
    const board = await loadPaperBoard(db as never, "en", NOW);
    expect(board.cards.map((c) => [c.paper_id, c.rank])).toEqual([
      ["2612.00003", 1],
      ["2612.00002", 2],
    ]);
    expect(board.cards[1].trend.map((t) => t.day)).toEqual([
      "2026-12-12",
      "2026-12-14",
    ]);
    expect(board.pickCard?.rank).toBe(3);
  });

  it("falls back to the week by upvotes before any trend day is stored", async () => {
    const board = await loadPaperBoard(db as never, "en", NOW);
    expect(board.cards.map((c) => c.paper_id)).toEqual([
      "2612.00002",
      "2612.00003",
    ]);
    expect(
      board.cards.every((c) => c.rank === null && c.trend.length === 0)
    ).toBe(true);
  });

  it("gives a card the proxy path of its stored thumbnail, and null when it has none", async () => {
    await db
      .prepare(
        "UPDATE papers SET thumbnail_url = 'https://arxiv.org/html/2612.00002v1/fig1.png', thumbnail_source = 'figure' WHERE paper_id = '2612.00002'"
      )
      .run();
    const board = await loadPaperBoard(db as never, "en", NOW);
    expect(
      board.cards.find((c) => c.paper_id === "2612.00002")?.thumbnail_url
    ).toMatch(/^\/api\/paper-thumb\/2612\.00002\?v=[0-9a-f]{8}$/);
    expect(
      board.cards.find((c) => c.paper_id === "2612.00003")?.thumbnail_url
    ).toBeNull();
  });

  it("gives each language its own deck and never the other one", async () => {
    const en = await loadPaperBoard(db as never, "en", NOW);
    const vi = await loadPaperBoard(db as never, "vi", NOW);
    expect(en.pickCard?.deck?.lang).toBe("en");
    expect(vi.pickCard?.deck).toBeNull();
    expect(vi.pickCard?.deck_elsewhere).toBe(true);
    expect(vi.cards.find((c) => c.paper_id === "2612.00002")?.deck?.lang).toBe(
      "vi"
    );
    const failed = vi.cards.find((c) => c.paper_id === "2612.00003");
    expect(failed?.deck).toBeNull();
    expect(failed?.deck_elsewhere).toBe(false);
  });

  it("loads one ranked card and misses the pick and unknown ids", async () => {
    await trend("2612.00003", "2026-12-14", 1);
    await trend("2612.00002", "2026-12-14", 2);
    await trend("2612.11844", "2026-12-14", 3);
    const hit = await loadRankedPaper(db as never, "2612.00002", "en", NOW);
    expect(hit?.paper_id).toBe("2612.00002");
    expect(hit?.rank).toBe(2);
    expect(
      await loadRankedPaper(db as never, "2612.11844", "en", NOW)
    ).toBeNull();
    expect(
      await loadRankedPaper(db as never, "2612.99999", "en", NOW)
    ).toBeNull();
  });

  it("keeps the page of a paper that dropped off the board, never one that was not shown", async () => {
    await paper("2612.00004", "2026-12-10", 30);
    await paper("2612.00005", "2026-12-10", 20);
    await trend("2612.00004", "2026-12-12", 2);
    await trend("2612.00005", "2026-12-12", 40);
    await trend("2612.00003", "2026-12-14", 1);
    const gone = await loadRankedPaper(db as never, "2612.00004", "en", NOW);
    expect(gone?.paper_id).toBe("2612.00004");
    expect(gone?.rank).toBeNull();
    expect(
      await loadRankedPaper(db as never, "2612.00005", "en", NOW)
    ).toBeNull();
    await trend("2612.11844", "2026-12-12", 1);
    expect(
      await loadRankedPaper(db as never, "2612.11844", "en", NOW)
    ).toBeNull();
    expect(
      (await loadPaperPageIds(db as never)).map((r) => r.paper_id)
    ).toEqual(["2612.00003", "2612.00004"]);
  });

  it("reads the dossier facts the figures draw", async () => {
    const day = await loadPaperDay(db as never, "2026-12-14", "en");
    expect(day?.card?.facts).toMatchObject({
      found: ["pwc"],
      swept: true,
      methodCount: 2,
      taskCount: 1,
      modelRepos: ["org/model"],
      lineage: [{ name: "PPO", year: 2017 }],
    });
  });
});
