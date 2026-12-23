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
import { FIRECRAWL_SCRAPE_URL } from "../papers/read-source.js";
import { saveThumbnail } from "../papers/thumbnail.js";
import { sweepThumbnails } from "../papers/thumbnail-sweep.js";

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
  "0118_semantic.sql",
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
let arxivHtml = "";
let hfCard = false;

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
        return new Response(arxivHtml);
      if (url.startsWith("https://cdn-thumbnails.huggingface.co/"))
        return hfCard
          ? new Response(null, { headers: { "content-type": "image/png" } })
          : new Response("not found", { status: 404 });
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
    "semantic_usage",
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
  arxivHtml = fixture("arxiv-html-2612.11222.txt");
  hfCard = false;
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

  it("counts every Firecrawl scrape against the 20 a day, failed or unchanged, and starts over the next UTC day", async () => {
    // Every scrape fails, so no source row ever says firecrawl.
    const env = { DB: db, FIRECRAWL_API_KEY: "fc-key" };
    const scrapes = () => calls.filter((u) => u === FIRECRAWL_SCRAPE_URL);
    await addPaper("2612.00001", 100, sec(NOW));
    const sweep = (at: number) =>
      sweepDossiers(env, at, { only: ["2612.00001"] }, deps);
    for (let i = 0; i < 12; i++) await sweep(NOW + i * 60_000);
    expect(scrapes()).toHaveLength(20);
    expect((await sourceRows()).length).toBeGreaterThan(0);
    calls = [];
    expect((await sweep(NOW + 24 * HOUR)).firecrawl).toBe(2);
    expect(scrapes()).toHaveLength(2);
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

describe("paper thumbnails", () => {
  const FIGURE = "https://arxiv.org/html/2612.00001v1/overview.png";
  const HF =
    "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.00001.png";
  const REPO = "https://opengraph.githubassets.com/1/acme/widget";
  const thumb = (id: string) =>
    db
      .prepare(
        "SELECT thumbnail_url, thumbnail_source, thumbnail_at FROM papers WHERE paper_id = ?"
      )
      .bind(id)
      .first<{
        thumbnail_url: string | null;
        thumbnail_source: string | null;
        thumbnail_at: number | null;
      }>();
  const withFigure = (id: string) =>
    fixture("arxiv-html-2612.11222.txt").replace(
      "</article>",
      `<figure class="ltx_figure"><img src="${id}v1/overview.png" class="ltx_graphics" width="476" height="200"><figcaption class="ltx_caption">Figure 1: x</figcaption></figure></article>`
    );

  it("never replaces a better source with a worse one, and lets the same source refresh", async () => {
    await addPaper("2612.00001", 10, 1);
    expect(
      await saveThumbnail(db, "2612.00001", { url: REPO, source: "repo" }, 10)
    ).toBe(true);
    expect(
      await saveThumbnail(db, "2612.00001", { url: HF, source: "hf" }, 20)
    ).toBe(true);
    expect(
      await saveThumbnail(
        db,
        "2612.00001",
        { url: FIGURE, source: "figure" },
        30
      )
    ).toBe(true);
    expect(
      await saveThumbnail(db, "2612.00001", { url: HF, source: "hf" }, 40)
    ).toBe(false);
    expect(
      await saveThumbnail(db, "2612.00001", { url: REPO, source: "repo" }, 50)
    ).toBe(false);
    expect(await saveThumbnail(db, "2612.00001", null, 60)).toBe(true);
    expect(await thumb("2612.00001")).toEqual({
      thumbnail_url: FIGURE,
      thumbnail_source: "figure",
      thumbnail_at: 60,
    });
    const v2 = "https://arxiv.org/html/2612.00001v2/overview.png";
    expect(
      await saveThumbnail(db, "2612.00001", { url: v2, source: "figure" }, 70)
    ).toBe(true);
    expect((await thumb("2612.00001"))?.thumbnail_url).toBe(v2);
  });

  it("a dossier sweep stores the picture it chose on the paper", async () => {
    await addPaper("2612.00001", 100, sec(NOW));
    arxivHtml = withFigure("2612.00001");
    const run = await sweepDossiers({ DB: db }, NOW, {}, deps);
    expect(run.swept[0].thumbnail).toBe("figure");
    expect(await thumb("2612.00001")).toEqual({
      thumbnail_url: FIGURE,
      thumbnail_source: "figure",
      thumbnail_at: sec(NOW),
    });
  });

  it("a later sweep that finds only a card keeps the figure", async () => {
    await addPaper("2612.00001", 100, sec(NOW));
    arxivHtml = withFigure("2612.00001");
    await sweepDossiers({ DB: db }, NOW, {}, deps);
    arxivHtml = fixture("arxiv-html-2612.11222.txt");
    hfCard = true;
    await sweepDossiers({ DB: db }, NOW + 7 * HOUR, {}, deps);
    expect((await thumb("2612.00001"))?.thumbnail_source).toBe("figure");
  });

  describe("the catch-up step", () => {
    const addListed = (
      id: string,
      listedOn: string,
      upvotes: number,
      hf: boolean
    ) =>
      db
        .prepare(
          "INSERT INTO papers (paper_id, title, authors, listed_on, hf_listed_on, upvotes, first_seen_at, updated_at) VALUES (?, ?, '[]', ?, ?, ?, 1, 1)"
        )
        .bind(id, `Paper ${id}`, listedOn, hf ? listedOn : null, upvotes)
        .run();

    it("looks at the paper of the day first, then Hugging Face papers by upvotes, 3 a run", async () => {
      await addListed("2612.00001", "2026-12-13", 5, true);
      await addListed("2612.00002", "2026-12-13", 50, true);
      await addListed("2612.00003", "2026-12-13", 500, false);
      await addListed("2612.00004", "2026-12-13", 20, true);
      await db
        .prepare(
          "INSERT INTO paper_of_day (date, item_id, paper_id, title, paper_url, abstract, created_at, updated_at) VALUES ('2026-12-13', 'i', '2612.00001', 't', 'u', 'a', 1, 1)"
        )
        .run();
      const run = await sweepThumbnails({ DB: db }, NOW, {}, deps);
      expect(run.swept.map((p) => p.paperId)).toEqual([
        "2612.00001",
        "2612.00002",
        "2612.00004",
      ]);
      const next = await sweepThumbnails({ DB: db }, NOW + 1000, {}, deps);
      expect(next.swept.map((p) => p.paperId)).toEqual(["2612.00003"]);
    });

    it("takes the figure when the page has one: one arXiv read, no HEAD", async () => {
      await addListed("2612.00001", "2026-12-13", 5, true);
      arxivHtml = withFigure("2612.00001");
      const run = await sweepThumbnails({ DB: db }, NOW, {}, deps);
      expect(run.swept).toEqual([
        { paperId: "2612.00001", source: "figure", subrequests: 1 },
      ]);
      expect(calls).toEqual(["https://arxiv.org/html/2612.00001"]);
    });

    it("falls to the Hugging Face card for a Hugging Face paper, and to the repo a dossier found", async () => {
      await addListed("2612.00001", "2026-12-13", 5, true);
      hfCard = true;
      await sweepThumbnails({ DB: db }, NOW, {}, deps);
      expect((await thumb("2612.00001"))?.thumbnail_source).toBe("hf");

      await addListed("2612.00002", "2026-12-13", 4, false);
      await db
        .prepare(
          'INSERT INTO paper_sources (paper_id, kind, url, via, status, facts, fetched_at) VALUES (\'2612.00002\', \'repo\', \'https://github.com/acme/widget\', \'fetch\', 200, \'{"kind":"repo","repo":"acme/widget","stars":1,"readme":"x"}\', 1)'
        )
        .run();
      calls = [];
      await sweepThumbnails({ DB: db }, NOW + 1000, {}, deps);
      expect(await thumb("2612.00002")).toMatchObject({
        thumbnail_url: REPO,
        thumbnail_source: "repo",
      });
      expect(calls.some((u) => u.includes("cdn-thumbnails"))).toBe(false);
    });

    it("retries a paper with no figure every 6 hours for 3 days, and never one that has a figure", async () => {
      await addListed("2612.00001", "2026-12-13", 5, true);
      const first = await sweepThumbnails({ DB: db }, NOW, {}, deps);
      expect(first.swept[0].source).toBeNull();
      expect((await thumb("2612.00001"))?.thumbnail_url).toBeNull();
      expect(
        (await sweepThumbnails({ DB: db }, NOW + 5 * HOUR, {}, deps)).looked
      ).toBe(0);
      hfCard = true;
      const retry = await sweepThumbnails({ DB: db }, NOW + 7 * HOUR, {}, deps);
      expect(retry.swept[0].source).toBe("hf");
      arxivHtml = withFigure("2612.00001");
      const upgrade = await sweepThumbnails(
        { DB: db },
        NOW + 14 * HOUR,
        {},
        deps
      );
      expect(upgrade.swept[0].source).toBe("figure");
      expect(
        (await sweepThumbnails({ DB: db }, NOW + 24 * HOUR, {}, deps)).looked
      ).toBe(0);
    });

    it("stops retrying after 3 days and never starts on a paper older than 30 days", async () => {
      await addListed("2612.00001", "2026-12-08", 5, true);
      await addListed("2612.00002", "2026-11-01", 5, true);
      const first = await sweepThumbnails({ DB: db }, NOW, {}, deps);
      expect(first.swept.map((p) => p.paperId)).toEqual(["2612.00001"]);
      expect(
        (await sweepThumbnails({ DB: db }, NOW + 8 * HOUR, {}, deps)).looked
      ).toBe(0);
    });
  });
});
