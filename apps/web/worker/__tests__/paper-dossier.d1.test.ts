/**
 * The paper dossier over a real D1 database (Miniflare): which papers a run
 * sweeps, the 6, 24 and 72 hour schedule, and that a rerun on unchanged
 * sources writes no row. Sources are stubbed at `fetch` with responses cut
 * from the live ones.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  type DossierRow,
  sweepDossiers,
  upsertSources,
} from "../papers/dossier.js";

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
  "0108_paper_trend_days.sql",
];
const fixture = (name: string) =>
  readFileSync(path.join(ROOT, "worker/papers/__fixtures__", name), "utf8");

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
let calls: string[] = [];
let failAll = false;

const NOW = Date.parse("2026-12-14T08:00:00Z");
const HOUR = 3_600_000;
const deps = { pace: async () => undefined };

function stub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (failAll) return new Response("down", { status: 500 });
      if (url.startsWith("https://huggingface.co/api/papers/"))
        return new Response(fixture("hf-paper-2612.05429.json"));
      if (url.startsWith("https://paperswithcode.co/api/v1/papers/"))
        return new Response(fixture("pwc-paper-2612.05429.json"));
      if (url.startsWith("https://arxiv.org/html/"))
        return new Response(fixture("arxiv-html-2612.11222.txt"));
      if (url.startsWith("https://raw.githubusercontent.com/"))
        return new Response(fixture("readme-2612.11222.txt"));
      if (url.endsWith("/raw/main/README.md"))
        return new Response(fixture("model-card-vidu-s3.txt"));
      return new Response("not found", { status: 404 });
    })
  );
}

async function addPaper(id: string, upvotes: number, firstSeenAt: number) {
  await db
    .prepare(
      "INSERT INTO papers (paper_id, title, authors, listed_on, upvotes, first_seen_at, updated_at) VALUES (?, ?, '[\"A. Author\"]', '2026-12-14', ?, ?, ?)"
    )
    .bind(id, `Paper ${id}`, upvotes, firstSeenAt, firstSeenAt)
    .run();
}

const sourceRows = async () =>
  (
    await db
      .prepare(
        "SELECT paper_id, kind, url, fetched_at FROM paper_sources ORDER BY paper_id, kind"
      )
      .all<{
        paper_id: string;
        kind: string;
        url: string;
        fetched_at: number;
      }>()
  ).results ?? [];
const paper = (id: string) =>
  db
    .prepare("SELECT dossier_at, dossier_due FROM papers WHERE paper_id = ?")
    .bind(id)
    .first<{ dossier_at: number | null; dossier_due: number | null }>();

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "paper-dossier-d1",
    workers: [
      {
        config: {
          name: "paper-dossier-d1",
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

beforeEach(async () => {
  for (const t of [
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
  calls = [];
  failAll = false;
  stub();
});
afterEach(() => vi.unstubAllGlobals());

const sec = (ms: number) => Math.floor(ms / 1000);

describe("paper_sources upsert", () => {
  const row = (facts: Record<string, unknown> = {}): DossierRow => ({
    kind: "repo",
    url: "https://github.com/a/b",
    via: "fetch",
    status: 200,
    facts: {
      kind: "repo",
      repo: "a/b",
      stars: 1,
      readme: "x".repeat(50),
      ...facts,
    },
  });

  it("writes a row once, a rerun changes nothing, a changed fact rewrites only that row", async () => {
    expect(await upsertSources(db, "p1", [row()], 100)).toBe(1);
    expect(await upsertSources(db, "p1", [row()], 200)).toBe(0);
    expect((await sourceRows())[0].fetched_at).toBe(100);
    expect(await upsertSources(db, "p1", [row({ stars: 2 })], 300)).toBe(1);
    expect((await sourceRows())[0].fetched_at).toBe(300);
    expect(
      await upsertSources(
        db,
        "p1",
        [{ ...row({ stars: 2 }), via: "firecrawl" }],
        400
      )
    ).toBe(1);
  });
});

describe("paper-dossier sweep", () => {
  it("sweeps the due papers of the top 8, 3 a run, and no more than 8 subrequests a paper", async () => {
    for (let i = 0; i < 10; i++)
      await addPaper(`2612.0000${i}`, 100 - i * 5, sec(NOW));
    const run = await sweepDossiers({ DB: db }, NOW, {}, deps);
    expect(run).toMatchObject({ pool: 8, due: 3 });
    expect(run.swept.map((p) => p.paperId)).toEqual([
      "2612.00000",
      "2612.00001",
      "2612.00002",
    ]);
    for (const p of run.swept) expect(p.subrequests).toBeLessThanOrEqual(8);
    expect(run.subrequests).toBe(calls.length);
    const next = await sweepDossiers({ DB: db }, NOW + 1000, {}, deps);
    expect(next.swept.map((p) => p.paperId)).toEqual([
      "2612.00003",
      "2612.00004",
      "2612.00005",
    ]);
    const last = await sweepDossiers({ DB: db }, NOW + 2000, {}, deps);
    expect(last.swept.map((p) => p.paperId)).toEqual([
      "2612.00006",
      "2612.00007",
    ]);
    const none = await sweepDossiers({ DB: db }, NOW + 3000, {}, deps);
    expect(none).toMatchObject({ pool: 8, due: 0, subrequests: 0 });
    const papers = (
      await db
        .prepare(
          "SELECT paper_id FROM papers WHERE dossier_at IS NULL ORDER BY paper_id"
        )
        .all<{ paper_id: string }>()
    ).results;
    expect(papers.map((p) => p.paper_id)).toEqual(["2612.00008", "2612.00009"]);
  });

  it("sweeps again 6, 24 and 72 hours after first sight, writes no source row for unchanged sources, then freezes", async () => {
    await addPaper("2612.00001", 100, sec(NOW));
    const first = await sweepDossiers({ DB: db }, NOW, {}, deps);
    expect(first.swept[0]).toMatchObject({ found: 6 - 1 });
    expect(first.changed).toBe(5);
    const stored = await sourceRows();
    expect(stored.map((r) => r.kind)).toEqual([
      "fulltext",
      "hf",
      "model-card",
      "pwc",
      "repo",
    ]);
    expect(await paper("2612.00001")).toEqual({
      dossier_at: sec(NOW),
      dossier_due: sec(NOW) + 6 * 3600,
    });

    const early = await sweepDossiers({ DB: db }, NOW + 5 * HOUR, {}, deps);
    expect(early.due).toBe(0);

    const at6 = await sweepDossiers({ DB: db }, NOW + 7 * HOUR, {}, deps);
    expect(at6.swept).toHaveLength(1);
    expect(at6.changed).toBe(0);
    expect(await sourceRows()).toEqual(stored);
    expect((await paper("2612.00001"))?.dossier_due).toBe(sec(NOW) + 24 * 3600);

    expect(
      (await sweepDossiers({ DB: db }, NOW + 25 * HOUR, {}, deps)).changed
    ).toBe(0);
    expect((await paper("2612.00001"))?.dossier_due).toBe(sec(NOW) + 72 * 3600);
    expect(
      (await sweepDossiers({ DB: db }, NOW + 73 * HOUR, {}, deps)).changed
    ).toBe(0);
    expect(await paper("2612.00001")).toMatchObject({ dossier_due: null });
    expect(
      (await sweepDossiers({ DB: db }, NOW + 100 * HOUR, {}, deps)).due
    ).toBe(0);
  });

  it("retries in an hour when no source answers, and does not mark the paper swept", async () => {
    await addPaper("2612.00001", 100, sec(NOW));
    failAll = true;
    const run = await sweepDossiers({ DB: db }, NOW, {}, deps);
    expect(run.swept[0]).toMatchObject({ found: 0 });
    expect(await paper("2612.00001")).toEqual({
      dossier_at: null,
      dossier_due: sec(NOW) + 3600,
    });
    failAll = false;
    expect((await sweepDossiers({ DB: db }, NOW + 1000, {}, deps)).due).toBe(0);
    const retry = await sweepDossiers(
      { DB: db },
      NOW + 61 * 60 * 1000,
      {},
      deps
    );
    expect(retry.swept[0].found).toBe(5);
  });

  it("leaves a paper for the next run once the step's time is spent", async () => {
    await addPaper("2612.00001", 100, sec(NOW));
    await addPaper("2612.00002", 90, sec(NOW));
    let t = 0;
    const clock = { ...deps, now: () => (t += 30_000) };
    const run = await sweepDossiers({ DB: db }, NOW, {}, clock);
    expect(run.swept).toHaveLength(0);
    expect(run.notes[0]).toMatch(/step time spent/);
  });
});
