import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BACKFILL_TRANSLATE_CAP,
  buildMissingMediaQuery,
  buildMissingSummaryQuery,
  buildMissingTranslationQuery,
  buildUnscoredItemsQuery,
  huggingNewsDetailUrl,
  LLM_TRIES_CAP,
  LLM_TRIES_COOLDOWN_SEC,
  LLM_TRIES_RECORD_SQL,
  planBackfillUpdate,
} from "../backfill.js";

describe("buildMissingSummaryQuery", () => {
  it("gates on status='published' and empty/null summary", () => {
    const sql = buildMissingSummaryQuery(15);
    expect(sql).toContain("status = 'published'");
    expect(sql).toMatch(/summary IS NULL OR summary = ''/);
    expect(sql).toContain("media_manifest");
  });

  it("re-fetches stored RSS teasers so they are replaced by the article", () => {
    const sql = buildMissingSummaryQuery(15);
    expect(sql).toContain("LIKE '%[…]'");
    expect(sql).toContain("LIKE '%[...]'");
    expect(sql).toContain("'%Read more%'");
  });

  it("orders most-recent-first and respects the given limit", () => {
    const sql = buildMissingSummaryQuery(7);
    expect(sql).toMatch(/ORDER BY published_at DESC/);
    expect(sql).toContain("LIMIT 7");
  });

  it("defaults to the standard cap when no limit is given", () => {
    expect(buildMissingSummaryQuery()).toContain("LIMIT 15");
  });
});

describe("buildMissingMediaQuery", () => {
  // Executes the predicate. A string-shape assertion cannot catch a filter
  // that still drops a legacy image_url row with an empty manifest.
  function selectedIds(rows: ReadonlyArray<Record<string, unknown>>): string[] {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(`
        CREATE TABLE items (
          id TEXT PRIMARY KEY,
          url TEXT,
          source_id TEXT,
          status TEXT,
          summary TEXT,
          image_url TEXT,
          media_manifest TEXT NOT NULL DEFAULT '[]',
          published_at INTEGER
        );
      `);
      const insert = db.prepare(
        `INSERT INTO items (id, url, source_id, status, summary, image_url, media_manifest, published_at)
         VALUES (?, ?, 'hn', ?, ?, ?, ?, ?)`
      );
      for (const row of rows) {
        // `null` and `undefined` must both land as SQL NULL; String(null)
        // would store the literal text "null" and quietly pass a gate test.
        const text = (value: unknown): string | null =>
          value === null || value === undefined ? null : String(value);
        insert.run(
          String(row.id),
          `https://example.com/${String(row.id)}`,
          String(row.status),
          text(row.summary),
          text(row.image_url),
          text(row.media_manifest) ?? "[]",
          Number(row.published_at ?? 0)
        );
      }
      const found = db.prepare(buildMissingMediaQuery(1000)).all() as Array<{
        id: string;
      }>;
      return found.map((row) => row.id);
    } finally {
      db.close();
    }
  }

  const populated = JSON.stringify({
    version: 1,
    assets: [{ type: "image", url: "https://cdn.example/hero.jpg" }],
  });

  it("now selects a published row with a legacy image_url and an empty manifest", () => {
    expect(
      selectedIds([
        {
          id: "legacy-image-empty-manifest",
          status: "published",
          summary: "A real summary",
          image_url: "https://legacy.example/pre-0024.jpg",
          media_manifest: "[]",
          published_at: 10,
        },
      ])
    ).toEqual(["legacy-image-empty-manifest"]);
  });

  it("still selects rows with no image_url at all", () => {
    expect(
      selectedIds([
        {
          id: "no-image",
          status: "published",
          summary: "A real summary",
          image_url: null,
          media_manifest: "[]",
          published_at: 10,
        },
      ])
    ).toEqual(["no-image"]);
  });

  it("never selects a row whose manifest is already populated", () => {
    expect(
      selectedIds([
        {
          id: "populated",
          status: "published",
          summary: "A real summary",
          image_url: null,
          media_manifest: populated,
          published_at: 20,
        },
        {
          id: "populated-with-image",
          status: "published",
          summary: "A real summary",
          image_url: "https://legacy.example/pre-0024.jpg",
          media_manifest: populated,
          published_at: 21,
        },
      ])
    ).toEqual([]);
  });

  it("still honours the published and non-empty-summary gates", () => {
    expect(
      selectedIds([
        {
          id: "draft",
          status: "draft",
          summary: "A real summary",
          image_url: null,
          media_manifest: "[]",
          published_at: 30,
        },
        {
          id: "no-summary",
          status: "published",
          summary: "",
          image_url: null,
          media_manifest: "[]",
          published_at: 31,
        },
        {
          id: "null-summary",
          status: "published",
          summary: null,
          image_url: null,
          media_manifest: "[]",
          published_at: 32,
        },
      ])
    ).toEqual([]);
  });

  it("stays bounded and drains most-recent-first", () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(`
        CREATE TABLE items (
          id TEXT PRIMARY KEY,
          url TEXT,
          source_id TEXT,
          status TEXT,
          summary TEXT,
          image_url TEXT,
          media_manifest TEXT NOT NULL DEFAULT '[]',
          published_at INTEGER
        );
      `);
      const insert = db.prepare(
        `INSERT INTO items (id, url, source_id, status, summary, image_url, media_manifest, published_at)
         VALUES (?, ?, 'hn', 'published', 'A real summary', 'https://legacy.example/a.jpg', '[]', ?)`
      );
      for (let i = 0; i < 40; i++) {
        insert.run(`row-${i}`, `https://example.com/${i}`, i);
      }
      const found = db.prepare(buildMissingMediaQuery(15)).all() as Array<{
        id: string;
      }>;

      // Bounded to the requested cap, and ordered most-recent-first.
      expect(found).toHaveLength(15);
      expect(found[0]?.id).toBe("row-39");
      expect(found.at(-1)?.id).toBe("row-25");
    } finally {
      db.close();
    }
  });

  it("targets published rows with a summary but no media manifest", () => {
    const sql = buildMissingMediaQuery(9);
    expect(sql).toContain("status = 'published'");
    expect(sql).toMatch(/summary IS NOT NULL AND summary != ''/);
    expect(sql).toMatch(
      /media_manifest IS NULL OR media_manifest = '' OR media_manifest = '\[\]'/
    );
    expect(sql).toContain("ORDER BY published_at DESC");
    expect(sql).toContain("LIMIT 9");
  });

  it("does not require a legacy image_url, so enriched rows stay reachable", () => {
    // Issue #207: gating on `image_url` being empty excluded every row that
    // already had a legacy og:image, which is exactly the set that needs a
    // media_manifest built. The column is still selected as manifest input.
    const sql = buildMissingMediaQuery();
    expect(sql).not.toMatch(/image_url IS NULL OR image_url = ''/);
    expect(sql).toContain("image_url");
  });
});

describe("BACKFILL_TRANSLATE_CAP", () => {
  it("defaults the missing-translation query to the raised hourly cap", () => {
    expect(BACKFILL_TRANSLATE_CAP).toBe(45);
    expect(buildMissingTranslationQuery()).toContain("LIMIT 45");
  });
});

describe("buildMissingTranslationQuery", () => {
  // Run the real SQL: what matters is which items get retried, not its text.
  function pick(
    rows: {
      id: string;
      status?: string;
      lang?: string;
      summary?: string;
      vi?: { title: string; summary: string } | null;
    }[]
  ): string[] {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE items (id TEXT, title TEXT, summary TEXT,
      source_lang TEXT, status TEXT, published_at INTEGER,
      summary_en TEXT, summary_en_revision INTEGER, source_revision INTEGER);
      CREATE TABLE translations (item_id TEXT, lang TEXT, title TEXT, summary TEXT);`);
    rows.forEach((r, n) => {
      db.prepare(
        "INSERT INTO items (id, title, summary, source_lang, status, published_at) VALUES (?, 't', ?, ?, ?, ?)"
      ).run(r.id, r.summary ?? "", r.lang ?? "en", r.status ?? "published", n);
      if (r.vi)
        db.prepare("INSERT INTO translations VALUES (?, 'vi', ?, ?)").run(
          r.id,
          r.vi.title,
          r.vi.summary
        );
    });
    return (
      db.prepare(buildMissingTranslationQuery(10)).all() as { id: string }[]
    )
      .map((r) => r.id)
      .sort();
  }

  it("retries a missing VI title, and a VI summary the source has but the row lacks", () => {
    expect(
      pick([
        { id: "no-vi", summary: "s", vi: null },
        { id: "empty-title", vi: { title: "", summary: "" } },
        {
          id: "dropped-summary",
          summary: "s",
          vi: { title: "T", summary: "" },
        },
        { id: "complete", summary: "s", vi: { title: "T", summary: "S" } },
        { id: "no-source-summary", vi: { title: "T", summary: "" } },
        { id: "vi-source", lang: "vi", vi: null },
        { id: "rejected", status: "rejected", vi: null },
      ])
    ).toEqual(["dropped-summary", "empty-title", "no-vi"]);
  });

  it("respects the given limit", () => {
    expect(buildMissingTranslationQuery(3)).toContain("LIMIT 3");
  });

  // 8c4408d9: the source summary was the page tagline "The fastest path from
  // prompt to production with Gemini", the EN pass judged it empty
  // (summary_en = ''), and the Vietnamese card kept the tagline.
  describe("a source the English pass judged empty", () => {
    function rows(
      vi: { title: string; summary: string } | null,
      revisions: { en: number; source: number }
    ) {
      const db = new DatabaseSync(":memory:");
      db.exec(`CREATE TABLE items (id TEXT, title TEXT, summary TEXT,
        source_lang TEXT, status TEXT, published_at INTEGER,
        summary_en TEXT, summary_en_revision INTEGER, source_revision INTEGER);
        CREATE TABLE translations (item_id TEXT, lang TEXT, title TEXT, summary TEXT);`);
      db.prepare(
        "INSERT INTO items VALUES ('a', 't', 'The fastest path from prompt to production with Gemini', 'en', 'published', 1, '', ?, ?)"
      ).run(revisions.en, revisions.source);
      if (vi)
        db.prepare("INSERT INTO translations VALUES ('a', 'vi', ?, ?)").run(
          vi.title,
          vi.summary
        );
      return db.prepare(buildMissingTranslationQuery(10)).all() as {
        id: string;
        en_no_text: number;
      }[];
    }

    it("flags the row so its summary is not translated", () => {
      const found = rows(null, { en: 1, source: 1 });
      expect(found.map((r) => [r.id, r.en_no_text])).toEqual([["a", 1]]);
    });

    it("does not flag a stale empty mark", () => {
      expect(rows(null, { en: 1, source: 2 })[0].en_no_text).toBe(0);
    });

    it("counts a translated title as done without a summary", () => {
      expect(rows({ title: "T", summary: "" }, { en: 1, source: 1 })).toEqual(
        []
      );
    });
  });

  it("treats a short VI summary of a long source as done", () => {
    // The card summary is one sentence, so a short VI summary of a long
    // article is the goal, not a cut. Length against the article is not a
    // reason to translate again.
    expect(
      pick([
        {
          id: "short-of-long",
          summary: "S".repeat(600),
          vi: { title: "T", summary: "V".repeat(100) },
        },
      ])
    ).toEqual([]);
    // Selecting the row again is the whole job. The query must not write
    // a replacement translation.
    const sql = buildMissingTranslationQuery();
    expect(sql).toMatch(/^\s*SELECT\b/);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|REPLACE)\b/);
  });
});

describe("buildUnscoredItemsQuery", () => {
  it("selects published items that never received an LLM score", () => {
    const sql = buildUnscoredItemsQuery(15);
    expect(sql).toContain("status = 'published'");
    expect(sql).toContain("llm_relevance IS NULL");
    // Merge fills tags without a score. Empty tags would hide those rows.
    expect(sql).not.toContain("tags = '[]'");
  });

  it("orders most-recent-first and respects the given limit", () => {
    const sql = buildUnscoredItemsQuery(4);
    expect(sql).toMatch(/ORDER BY published_at DESC/);
    expect(sql).toContain("LIMIT 4");
  });
});

describe("item_llm_tries ledger", () => {
  const now = 1_000_000;
  const ledger = readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../migrations/0082_item_llm_tries.sql"
    ),
    "utf8"
  );

  function setup(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE items (id TEXT, title TEXT, summary TEXT,
      source_lang TEXT, status TEXT, published_at INTEGER, tags TEXT,
      fetched_at INTEGER, llm_relevance REAL,
      summary_en TEXT, summary_en_revision INTEGER, source_revision INTEGER);
      CREATE TABLE translations (item_id TEXT, lang TEXT, title TEXT, summary TEXT);
      CREATE TABLE votes (item_id TEXT, value INTEGER);`);
    db.exec(ledger);
    return db;
  }

  function addItem(db: DatabaseSync, id: string, n: number): void {
    db.prepare(
      "INSERT INTO items (id, title, summary, source_lang, status, published_at, tags, fetched_at, llm_relevance) VALUES (?, 't', '', 'en', 'published', ?, '[]', 0, NULL)"
    ).run(id, n);
  }

  function addTries(
    db: DatabaseSync,
    id: string,
    kind: string,
    tries: number,
    lastTryAt: number
  ): void {
    db.prepare("INSERT INTO item_llm_tries VALUES (?, ?, ?, ?)").run(
      id,
      kind,
      tries,
      lastTryAt
    );
  }

  const ids = (db: DatabaseSync, sql: string) =>
    (db.prepare(sql).all() as { id: string }[]).map((r) => r.id).sort();

  // Chain down: the same 45 newest rows were sent every 30 minutes.
  it("holds a translate row at the cap out of the query until the cooldown passes", () => {
    const db = setup();
    for (const [n, id] of ["fresh", "below", "cooling", "expired"].entries())
      addItem(db, id, n);
    addTries(db, "below", "translate", LLM_TRIES_CAP - 1, now);
    addTries(db, "cooling", "translate", LLM_TRIES_CAP, now - 60);
    addTries(
      db,
      "expired",
      "translate",
      LLM_TRIES_CAP,
      now - LLM_TRIES_COOLDOWN_SEC - 1
    );
    expect(ids(db, buildMissingTranslationQuery(10, now))).toEqual([
      "below",
      "expired",
      "fresh",
    ]);
  });

  it("keeps each kind apart and leaves diagnostics (no clock) unfiltered", () => {
    const db = setup();
    addItem(db, "a", 1);
    addTries(db, "a", "en-summary", LLM_TRIES_CAP, now);
    expect(ids(db, buildMissingTranslationQuery(10, now))).toEqual(["a"]);
    addTries(db, "a", "translate", LLM_TRIES_CAP, now);
    expect(ids(db, buildMissingTranslationQuery(10, now))).toEqual([]);
    expect(ids(db, buildMissingTranslationQuery(10))).toEqual(["a"]);
  });

  // The rank-signal join needs most of the schema, so the score query is
  // checked for the shared gate, which the translate cases above execute.
  it("gates the score query on its own kind and only when given a clock", () => {
    expect(buildUnscoredItemsQuery(10, now)).toContain(
      "g.item_id = items.id AND g.kind = 'score'"
    );
    expect(buildUnscoredItemsQuery(10)).not.toContain("item_llm_tries");
  });

  it("counts an attempt per record call and stamps the time", () => {
    const db = setup();
    const record = db.prepare(LLM_TRIES_RECORD_SQL);
    record.run("a", "translate", 10);
    record.run("a", "translate", 20);
    expect(
      db.prepare("SELECT tries, last_try_at FROM item_llm_tries").get()
    ).toEqual({
      tries: 2,
      last_try_at: 20,
    });
  });
});

describe("huggingNewsDetailUrl", () => {
  it("appends /__data.json to the item's own canonical url", () => {
    expect(
      huggingNewsDetailUrl("https://huggingnews.com/ai/some-story-abc123")
    ).toBe("https://huggingnews.com/ai/some-story-abc123/__data.json");
  });
});

describe("planBackfillUpdate", () => {
  it("returns null when nothing usable was fetched (leaves item for next run)", () => {
    expect(planBackfillUpdate({ imageUrl: null }, {})).toBeNull();
    expect(
      planBackfillUpdate(
        { imageUrl: null },
        { imageUrl: "http://127.0.0.1/private.png" }
      )
    ).toBeNull();
  });

  it("accepts a media-only backfill and keeps the existing summary", () => {
    const plan = planBackfillUpdate(
      { summary: "Existing summary", imageUrl: null },
      { imageUrl: "https://x.com/i.png" }
    );
    expect(plan).toEqual({
      summary: null,
      imageUrl: "https://x.com/i.png",
      mediaManifest: {
        version: 1,
        assets: [{ type: "image", url: "https://x.com/i.png" }],
      },
    });
  });

  it("writes the fetched summary when there's no existing image", () => {
    const plan = planBackfillUpdate(
      { imageUrl: null },
      { summary: "A fetched summary", imageUrl: "https://x.com/i.png" }
    );
    expect(plan).toEqual({
      summary: "A fetched summary",
      imageUrl: "https://x.com/i.png",
      mediaManifest: {
        version: 1,
        assets: [{ type: "image", url: "https://x.com/i.png" }],
      },
    });
  });

  it("preserves a fetched bounded media manifest", () => {
    const plan = planBackfillUpdate(
      { imageUrl: null },
      {
        summary: "A fetched summary",
        mediaManifest: {
          version: 1,
          assets: [
            { type: "image", url: "https://x.com/hero.jpg" },
            { type: "video", url: "https://x.com/story.mp4" },
          ],
        },
      }
    );
    expect(plan?.mediaManifest?.assets).toHaveLength(2);
  });

  it("preserves and merges a richer existing manifest on backfill", () => {
    const plan = planBackfillUpdate(
      {
        imageUrl: "https://existing.com/original.png",
        mediaManifest: JSON.stringify({
          version: 1,
          assets: [
            {
              type: "video",
              url: "https://existing.com/story.mp4",
              poster_url: "https://existing.com/poster.png",
            },
          ],
        }),
      },
      {
        summary: "Fetched",
        mediaManifest: {
          version: 1,
          assets: [{ type: "image", url: "https://new.com/alternate.png" }],
        },
      }
    );
    expect(plan?.imageUrl).toBe("https://existing.com/poster.png");
    expect(plan?.mediaManifest?.assets).toEqual([
      {
        type: "video",
        url: "https://existing.com/story.mp4",
        poster_url: "https://existing.com/poster.png",
      },
      { type: "image", url: "https://new.com/alternate.png" },
    ]);
  });

  it("never overwrites a non-empty existing image_url with a freshly-fetched one", () => {
    const plan = planBackfillUpdate(
      { imageUrl: "https://existing.com/original.png" },
      { summary: "A fetched summary", imageUrl: "https://x.com/new.png" }
    );
    expect(plan?.imageUrl).toBe("https://existing.com/original.png");
  });

  it("keeps a finished summary when the fetch is cut off", () => {
    const plan = planBackfillUpdate(
      { summary: "Revenue climbed to $4.59 billion.", imageUrl: null },
      { summary: "An IPO prospectus seen by Reu…" }
    );
    expect(plan?.summary).toBeNull();
  });

  // #811: a techmeme permalink returns only the og:image already stored, and
  // the same teaser was rewritten on every run.
  it("returns null when the write would store what the row already holds", () => {
    const image = "https://cdn.example/story.jpg";
    expect(
      planBackfillUpdate(
        {
          summary: "Chipmakers tracked Wall Street losses as concerns … ",
          imageUrl: image,
          mediaManifest: JSON.stringify({
            version: 1,
            assets: [{ type: "image", url: image }],
          }),
        },
        {
          summary: "Chipmakers tracked Wall Street losses as concerns …",
          imageUrl: image,
        }
      )
    ).toBeNull();
  });

  it("replaces a cut-off summary with a finished fetch", () => {
    const plan = planBackfillUpdate(
      { summary: "An IPO prospectus seen by Reu…", imageUrl: null },
      {
        summary:
          "An IPO prospectus seen by Reuters put the loss at $41.97 billion.",
      }
    );
    expect(plan?.summary).toBe(
      "An IPO prospectus seen by Reuters put the loss at $41.97 billion."
    );
  });

  it("falls back to null imageUrl when neither existing nor fetched has one", () => {
    const plan = planBackfillUpdate(
      { imageUrl: null },
      { summary: "A fetched summary" }
    );
    expect(plan?.imageUrl).toBeNull();
  });
});
