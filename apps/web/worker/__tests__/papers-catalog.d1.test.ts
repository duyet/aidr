/**
 * The paper catalog over a real D1 database: the 30-minute step and the
 * backfill share one parse and one upsert, a rerun backfill changes nothing,
 * live values never go backwards, and each paper reaches the published
 * stories and model releases that name it.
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

const hf = vi.hoisted(() => ({
  byDate: new Map<string, unknown[]>(),
  calls: [] as string[],
}));

vi.mock("../sources/http.js", async (original) => ({
  ...(await original<typeof import("../sources/http.js")>()),
  fetchSourceJson: vi.fn(async (url: string) => {
    hf.calls.push(url);
    const date = new URL(url).searchParams.get("date") ?? "";
    const page = Number(new URL(url).searchParams.get("p") ?? 0);
    return page === 0 ? (hf.byDate.get(date) ?? []) : [];
  }),
}));

const { arxivListingFacts, hfPaperFacts } = await import(
  "../papers/sources.js"
);
const { backfillPaperDates, linkPaperStories, upsertPapers } = await import(
  "../papers/store.js"
);
const { writeModelReleases } = await import("../model-releases/store.js");
const { hfReleaseFacts } = await import("../model-releases/facts.js");
const { listPapers, loadPaperCatalog, loadPaperRelations } = await import(
  "../../src/lib/paper-queries.js"
);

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
  "0108_paper_thumbnails.sql",
  "0109_paper_trend_days.sql",
  "0116_model_profile.sql",
];
const fixture = (name: string) =>
  readFileSync(path.join(ROOT, "worker/sources/__fixtures__", name), "utf8");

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

function daily(
  id: string,
  date: string,
  upvotes: number,
  title = `Paper ${id}`
) {
  return {
    paper: {
      id,
      title,
      summary: "An abstract.",
      upvotes,
      submittedOnDailyAt: `${date}T00:00:00.000Z`,
      authors: [{ name: "Ada Lovelace" }, { name: "Alan Turing" }],
    },
  };
}

async function insertItem(row: {
  id: string;
  url: string;
  summary?: string;
  status?: string;
  duplicate_of?: string;
  fetched_at: number;
}) {
  await db
    .prepare(
      `INSERT INTO items (id, source_id, url, title, summary, published_at, fetched_at, status)
       VALUES (?, 'hn', ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      row.id,
      row.url,
      `Story ${row.id}`,
      row.summary ?? null,
      row.fetched_at,
      row.fetched_at,
      row.status ?? "published"
    )
    .run();
  if (row.duplicate_of)
    await db
      .prepare("UPDATE items SET duplicate_of = ? WHERE id = ?")
      .bind(row.duplicate_of, row.id)
      .run();
}

async function count(table: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "papers-catalog-d1",
    workers: [
      {
        config: {
          name: "papers-catalog-d1",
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
    "paper_decks",
    "paper_trend_days",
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
  hf.byDate.clear();
  hf.calls = [];
});

describe("paper sources", () => {
  it("reads new and cross-listed arXiv papers, never a new version of an old one", () => {
    const facts = arxivListingFacts(fixture("arxiv-rss.xml"));
    expect(facts.map((f) => f.paperId)).toEqual([
      "2611.08572",
      "2611.08613",
      "1607.02174",
    ]);
    expect(facts[1]).toMatchObject({
      listedOn: "2026-11-09",
      arxivListedOn: "2026-11-09",
      hfListedOn: null,
      authors: [
        "Binze Li",
        "Zihuan Zhang",
        "Seokhyun Baek",
        "Gillian K. Hadfield",
        "Tianmin Shu",
      ],
    });
  });

  it("dates a Daily Paper by the day Hugging Face listed it", () => {
    const facts = hfPaperFacts(JSON.parse(fixture("hf-daily-papers.json")));
    expect(facts.length).toBeGreaterThan(0);
    expect(facts[0]).toMatchObject({
      paperId: "2610.11959",
      listedOn: "2026-10-09",
      hfListedOn: "2026-10-09",
    });
  });
});

describe("paper catalog in D1", () => {
  it("a rerun backfill writes nothing new", async () => {
    hf.byDate.set("2026-12-09", [daily("2612.00001", "2026-12-09", 40)]);
    hf.byDate.set("2026-12-10", [
      daily("2612.00002", "2026-12-10", 12),
      daily("2612.00003v2", "2026-12-10", 3),
    ]);
    const now = Date.parse("2026-12-12T00:00:00Z");
    const first = await backfillPaperDates(
      db,
      ["2026-12-09", "2026-12-10"],
      now
    );
    expect(first).toMatchObject({ fetched: 3, papers: 3, failed: [] });
    const before = await db
      .prepare("SELECT * FROM papers ORDER BY paper_id")
      .all();
    const again = await backfillPaperDates(
      db,
      ["2026-12-09", "2026-12-10"],
      now + 3_600_000
    );
    expect(again.papers).toBe(0);
    const after = await db
      .prepare("SELECT * FROM papers ORDER BY paper_id")
      .all();
    expect(after.results).toEqual(before.results);
    expect(after.results.map((r) => r.paper_id)).toContain("2612.00003");
  });

  it("never lowers upvotes or moves a listing date later", async () => {
    const [live] = hfPaperFacts([daily("2612.00004", "2026-12-10", 50)]);
    const [stale] = hfPaperFacts([daily("2612.00004", "2026-12-11", 7)]);
    await upsertPapers(db, [live], 100);
    expect(await upsertPapers(db, [stale], 200)).toBe(0);
    const row = await db
      .prepare("SELECT upvotes, hf_listed_on, updated_at FROM papers")
      .first();
    expect(row).toEqual({
      upvotes: 50,
      hf_listed_on: "2026-12-10",
      updated_at: 100,
    });
  });

  it("links a paper to the published stories that name it, through merges", async () => {
    const t = Date.parse("2026-12-10T12:00:00Z") / 1000;
    const [paper] = hfPaperFacts([daily("2612.00005", "2026-12-10", 9)]);
    await upsertPapers(db, [paper], t);
    // An HN thread on the PDF, merged into a published canonical story.
    await insertItem({
      id: "canon",
      url: "https://example.com/news",
      fetched_at: t,
    });
    await insertItem({
      id: "hn",
      url: "https://arxiv.org/pdf/2612.00005v1",
      status: "merged",
      duplicate_of: "canon",
      fetched_at: t,
    });
    // A story naming it in its summary only.
    await insertItem({
      id: "blog",
      url: "https://blog.example/post",
      summary: "Details in arXiv:2612.00005.",
      fetched_at: t,
    });
    // A key source pointing at the Hugging Face page.
    await insertItem({
      id: "tweet",
      url: "https://x.com/a/status/1",
      fetched_at: t,
    });
    await db
      .prepare(
        "INSERT INTO item_sources (item_id, position, url) VALUES ('tweet', 0, 'https://huggingface.co/papers/2612.00005')"
      )
      .run();
    // A rejected story never shows.
    await insertItem({
      id: "spam",
      url: "https://arxiv.org/abs/2612.00005",
      status: "rejected",
      fetched_at: t,
    });

    expect(await linkPaperStories(db, t - 60, t + 60)).toBe(4);
    expect(await linkPaperStories(db, t - 60, t + 60)).toBe(0);
    await db
      .prepare("UPDATE items SET image_url = ? WHERE id = 'blog'")
      .bind("https://example.com/blog.jpg")
      .run();
    const rel = await loadPaperRelations(db, ["2612.00005"]);
    const news = rel.get("2612.00005")?.related_news ?? [];
    expect(news.map((s) => s.id).sort()).toEqual(["blog", "canon", "tweet"]);
    // A story's own image rides along; one with none sends null, never "".
    expect(news.find((s) => s.id === "blog")?.image_url).toBe(
      "https://example.com/blog.jpg"
    );
    expect(news.find((s) => s.id === "tweet")?.image_url).toBeNull();
  });

  it("lists the models whose Hugging Face tags cite the paper", async () => {
    const facts = hfReleaseFacts(
      { id: "Lab/Model-7B", createdAt: "2026-12-10T00:00:00Z" },
      ["arxiv:2612.00006", "arxiv:not-an-id", "license:mit"]
    );
    expect(facts?.paperIds).toEqual(["2612.00006"]);
    await writeModelReleases(db, facts ? [facts, facts] : [], 100);
    expect(await count("paper_models")).toBe(1);
    const rel = await loadPaperRelations(db, ["2612.00006"]);
    expect(rel.get("2612.00006")?.models).toEqual([
      {
        key: "hf:lab/model-7b",
        name: "Model-7B",
        org: "Lab",
        url: "https://huggingface.co/Lab/Model-7B",
      },
    ]);
  });

  it("shows Hugging Face's newest trending list in its own order", async () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    const hour = Math.floor(now / 3_600_000) * 3600;
    // An older list: its papers are no longer trending.
    await upsertPapers(
      db,
      hfPaperFacts([daily("2611.20009", "2026-11-20", 900)], hour - 7200),
      1
    );
    // The newest list puts a 56-upvote paper above a 300-upvote one.
    await upsertPapers(
      db,
      hfPaperFacts(
        [
          daily("2612.15631", "2026-12-11", 56),
          daily("2601.23265", "2026-02-02", 300),
        ],
        hour
      ),
      1
    );
    const catalog = await loadPaperCatalog(db, now);
    expect(catalog.trending.map((p) => p.paper_id)).toEqual([
      "2612.15631",
      "2601.23265",
    ]);
    expect(catalog.trending[0].sources).toEqual(["hf-daily", "hf-trending"]);
  });

  it("lists the most upvoted Daily Papers of each day and the arXiv papers AI;DR covered", async () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    const day1 = Array.from({ length: 10 }, (_, i) =>
      daily(`2612.1000${i}`, "2026-12-11", i)
    );
    await upsertPapers(db, hfPaperFacts(day1), 1);
    // arXiv-only papers show only when a published story links them.
    const arxiv = arxivListingFacts(fixture("arxiv-rss.xml")).map((f) => ({
      ...f,
      listedOn: "2026-12-10",
      arxivListedOn: "2026-12-10",
    }));
    await upsertPapers(db, arxiv, 1);
    await insertItem({
      id: "covered",
      url: "https://arxiv.org/abs/2611.08613",
      fetched_at: now / 1000,
    });
    await linkPaperStories(db, now / 1000 - 60, now / 1000 + 60);

    const catalog = await loadPaperCatalog(db, now);
    expect(catalog.recent.map((p) => p.paper_id)).toEqual([
      ...[9, 8, 7, 6, 5, 4, 3, 2].map((i) => `2612.1000${i}`),
      "2611.08613",
    ]);
    expect(catalog.recent.at(-1)).toMatchObject({
      listed_on: "2026-12-10",
      sources: ["arxiv"],
    });
    expect(catalog.recent.at(-1)?.related_news.map((s) => s.id)).toEqual([
      "covered",
    ]);
  });

  it("never repeats the paper of the day: not in the catalog, not as its own related news", async () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    const t0 = now / 1000;
    await upsertPapers(
      db,
      hfPaperFacts(
        [daily("2612.17246", "2026-12-11", 86)],
        Math.floor(t0 / 3600) * 3600
      ),
      1
    );
    await insertItem({
      id: "pick-story",
      url: "https://huggingface.co/papers/2612.17246",
      fetched_at: t0,
    });
    await insertItem({
      id: "other-story",
      url: "https://example.com/a",
      summary: "See arXiv:2612.17246",
      fetched_at: t0 - 10,
    });
    await linkPaperStories(db, t0 - 60, t0 + 60);
    await db
      .prepare(
        `INSERT INTO paper_of_day (date, item_id, paper_id, title, paper_url, abstract, created_at, updated_at)
         VALUES ('2026-12-12', 'pick-story', '2612.17246', 'Latent Knowledge', 'https://arxiv.org/abs/2612.17246', 'x', 1, 1)`
      )
      .run();

    const [pick] = await listPapers(db, 1);
    expect(pick.related_news.map((s) => s.id)).toEqual(["other-story"]);
    const catalog = await loadPaperCatalog(db, now);
    expect(catalog.trending).toEqual([]);
    expect(catalog.recent).toEqual([]);
  });

  describe("thumbnail_url", () => {
    const FIGURE = "https://arxiv.org/html/2612.17246v1/overview.png";
    const setThumb = (id: string, url: string | null, source = "figure") =>
      db
        .prepare(
          "UPDATE papers SET thumbnail_url = ?, thumbnail_source = ? WHERE paper_id = ?"
        )
        .bind(url, source, id)
        .run();

    it("gives a catalog listing the proxy path of its stored picture, never the publisher's address", async () => {
      const now = Date.parse("2026-12-12T10:00:00Z");
      const hour = Math.floor(now / 3_600_000) * 3600;
      await upsertPapers(
        db,
        hfPaperFacts(
          [
            daily("2612.15631", "2026-12-11", 56),
            daily("2612.15632", "2026-12-11", 40),
            daily("2612.15633", "2026-12-11", 30),
          ],
          hour
        ),
        1
      );
      await setThumb("2612.15631", FIGURE);
      await setThumb("2612.15632", "https://evil.example/x.png");
      const { trending } = await loadPaperCatalog(db, now);
      const by = new Map(trending.map((p) => [p.paper_id, p.thumbnail_url]));
      expect(by.get("2612.15631")).toMatch(
        /^\/api\/paper-thumb\/2612\.15631\?v=[0-9a-f]{8}$/
      );
      expect(by.get("2612.15631")).not.toContain("arxiv.org");
      expect(by.get("2612.15632")).toBeNull();
      expect(by.get("2612.15633")).toBeNull();
    });

    it("changes the version when a better source replaces the picture", async () => {
      const now = Date.parse("2026-12-12T10:00:00Z");
      await upsertPapers(
        db,
        hfPaperFacts(
          [daily("2612.15631", "2026-12-11", 56)],
          Math.floor(now / 3_600_000) * 3600
        ),
        1
      );
      const hfCard =
        "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.15631.png";
      await setThumb("2612.15631", hfCard, "hf");
      const before = (await loadPaperCatalog(db, now)).trending[0]
        .thumbnail_url;
      await setThumb("2612.15631", FIGURE.replace("17246", "15631"));
      const after = (await loadPaperCatalog(db, now)).trending[0].thumbnail_url;
      expect(before).not.toBe(after);
    });

    it("gives the paper of the day the picture of its papers row, and null when it has no row", async () => {
      await upsertPapers(
        db,
        hfPaperFacts([daily("2612.17246", "2026-12-11", 86)], 3600),
        1
      );
      await setThumb("2612.17246", FIGURE);
      const pick = (date: string, id: string | null) =>
        db
          .prepare(
            `INSERT INTO paper_of_day (date, item_id, paper_id, title, paper_url, abstract, created_at, updated_at)
             VALUES (?, 'i-' || ?, ?, 't', 'https://arxiv.org/abs/x', 'x', 1, 1)`
          )
          .bind(date, date, id)
          .run();
      await pick("2026-12-12", "2612.17246");
      await pick("2026-12-11", null);
      await pick("2026-12-10", "2612.99999");
      const byDate = new Map(
        (await listPapers(db, 5)).map((p) => [p.date, p.thumbnail_url])
      );
      expect(byDate.get("2026-12-12")).toMatch(
        /^\/api\/paper-thumb\/2612\.17246\?v=/
      );
      expect(byDate.get("2026-12-11")).toBeNull();
      expect(byDate.get("2026-12-10")).toBeNull();
    });
  });
});
