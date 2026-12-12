import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IMAGE_FINDER_VERSION, IMAGE_RETRY_CAP } from "../backfill.js";
import { backfillContent } from "../ingest/backfill.js";
import type { IngestContext } from "../ingest/context.js";

function sqliteD1(sqlite: DatabaseSync) {
  type Input = null | number | bigint | string | NodeJS.ArrayBufferView;
  return {
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      const out = [];
      for (const statement of statements) out.push(await statement.run());
      return out;
    },
    prepare(sql: string) {
      const statement = sqlite.prepare(sql);
      let args: Input[] = [];
      const prepared = {
        bind: (...next: unknown[]) => {
          args = next as Input[];
          return prepared;
        },
        all: async () => ({ results: statement.all(...args) as unknown[] }),
        first: async () => statement.get(...args) ?? null,
        run: async () => ({
          success: true,
          meta: { changes: Number(statement.run(...args).changes) },
        }),
      };
      return prepared;
    },
  } as unknown as D1Database;
}

function context(sqlite: DatabaseSync): IngestContext {
  return {
    step: { do: async (_name: string, fn: () => unknown) => fn() },
    env: { DB: sqliteD1(sqlite) },
    runId: "run",
    steps: [],
    mode: {},
  } as unknown as IngestContext;
}

const now = () => Math.floor(Date.now() / 1000);

function schema(sqlite: DatabaseSync): void {
  sqlite.exec(`
    CREATE TABLE items (
      id TEXT PRIMARY KEY, url TEXT, source_id TEXT, status TEXT,
      summary TEXT, image_url TEXT,
      media_manifest TEXT NOT NULL DEFAULT '{"version":1,"assets":[]}',
      published_at INTEGER, rank_score REAL NOT NULL DEFAULT 0,
      summary_checked_at INTEGER, image_checked_version INTEGER
    );
    CREATE TABLE item_sources (
      item_id TEXT NOT NULL, position INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'source', author TEXT, posted_at INTEGER,
      quote TEXT, url TEXT,
      PRIMARY KEY (item_id, position)
    );
  `);
}

function insertStory(
  sqlite: DatabaseSync,
  story: {
    id: string;
    url: string;
    rank?: number;
    ageSec?: number;
    imageUrl?: string | null;
    checkedVersion?: number | null;
    sourceId?: string;
  }
): void {
  sqlite
    .prepare(
      `INSERT INTO items (id, url, source_id, status, summary, image_url,
         published_at, rank_score, image_checked_version)
       VALUES (?, ?, ?, 'published', 'A finished summary.', ?, ?, ?, ?)`
    )
    .run(
      story.id,
      story.url,
      story.sourceId ?? "arxiv-research",
      story.imageUrl ?? null,
      now() - (story.ageSec ?? 3600),
      story.rank ?? 0,
      story.checkedVersion ?? null
    );
}

const ARXIV_ID = "2511.04321";
const FIGURE = `https://arxiv.org/html/${ARXIV_ID}v1/x1.png`;

function page(body: string): Response {
  return new Response(`<html><head></head><body>${body}</body></html>`, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

/** arXiv abstract pages have no og:image; the HTML rendition has a figure. */
function arxivFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (/^https:\/\/arxiv\.org\/html\/([^/]+)$/.test(url)) {
      const id = url.split("/html/")[1];
      return page(`<img src="${id}v1/x1.png">`);
    }
    return page("");
  });
}

function imageOf(sqlite: DatabaseSync, id: string) {
  return sqlite
    .prepare(
      "SELECT image_url, media_manifest, image_checked_version FROM items WHERE id = ?"
    )
    .get(id) as {
    image_url: string | null;
    media_manifest: string;
    image_checked_version: number | null;
  };
}

function stepOf(ctx: IngestContext) {
  return ctx.steps.find((step) => step.name === "backfill-content");
}

describe("backfillContent picture retry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("gives an imageless arXiv story its figure on the next backfill, once", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      schema(sqlite);
      insertStory(sqlite, {
        id: "paper",
        url: `https://arxiv.org/abs/${ARXIV_ID}`,
      });
      const fetchMock = arxivFetch();
      vi.stubGlobal("fetch", fetchMock);

      const ctx = context(sqlite);
      await backfillContent(ctx);

      const row = imageOf(sqlite, "paper");
      expect(row.image_url).toBe(FIGURE);
      expect(row.media_manifest).toContain(FIGURE);
      expect(row.image_checked_version).toBe(IMAGE_FINDER_VERSION);
      expect(stepOf(ctx)?.reason).toBe(
        "picture retry: found 1 of 1 imageless stories"
      );

      const fetches = fetchMock.mock.calls.length;
      await backfillContent(context(sqlite));
      expect(fetchMock.mock.calls.length).toBe(fetches);
    } finally {
      sqlite.close();
    }
  });

  it("does not fetch a story the finder found nothing for a second time", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      schema(sqlite);
      insertStory(sqlite, {
        id: "blocked",
        url: "https://blocked.example/story",
        sourceId: "openai",
      });
      const fetchMock = vi.fn(
        async () => new Response("Forbidden", { status: 403 })
      );
      vi.stubGlobal("fetch", fetchMock);

      const ctx = context(sqlite);
      await backfillContent(ctx);
      expect(imageOf(sqlite, "blocked")).toMatchObject({
        image_url: null,
        image_checked_version: IMAGE_FINDER_VERSION,
      });
      expect(stepOf(ctx)?.reason).toBe(
        "picture retry: found 0 of 1 imageless stories"
      );
      const fetches = fetchMock.mock.calls.length;
      expect(fetches).toBeGreaterThan(0);

      const again = context(sqlite);
      await backfillContent(again);
      expect(fetchMock.mock.calls.length).toBe(fetches);
      expect(stepOf(again)?.reason).toBeUndefined();
    } finally {
      sqlite.close();
    }
  });

  it("tries a story checked by an older finder version again", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      schema(sqlite);
      insertStory(sqlite, {
        id: "paper",
        url: `https://arxiv.org/abs/${ARXIV_ID}`,
        checkedVersion: IMAGE_FINDER_VERSION - 1,
      });
      vi.stubGlobal("fetch", arxivFetch());

      await backfillContent(context(sqlite));

      expect(imageOf(sqlite, "paper").image_url).toBe(FIGURE);
    } finally {
      sqlite.close();
    }
  });

  it("takes the top of the edition first and stops at the per-run cap", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      schema(sqlite);
      const total = IMAGE_RETRY_CAP + 3;
      for (let i = 0; i < total; i++) {
        insertStory(sqlite, {
          id: `p${i}`,
          url: `https://arxiv.org/abs/2511.${String(1000 + i)}`,
          rank: i,
        });
      }
      vi.stubGlobal("fetch", arxivFetch());

      const ctx = context(sqlite);
      await backfillContent(ctx);

      const done = (
        sqlite
          .prepare(
            "SELECT id FROM items WHERE image_checked_version IS NOT NULL ORDER BY rank_score DESC"
          )
          .all() as Array<{ id: string }>
      ).map((row) => row.id);
      expect(done).toEqual(
        Array.from({ length: IMAGE_RETRY_CAP }, (_, i) => `p${total - 1 - i}`)
      );
      expect(stepOf(ctx)?.reason).toBe(
        `picture retry: found ${IMAGE_RETRY_CAP} of ${IMAGE_RETRY_CAP} imageless stories`
      );

      await backfillContent(context(sqlite));
      expect(
        sqlite
          .prepare(
            "SELECT COUNT(*) AS n FROM items WHERE image_checked_version IS NOT NULL"
          )
          .get()
      ).toEqual({ n: total });
    } finally {
      sqlite.close();
    }
  });

  it("leaves old stories and stories that already have a picture alone", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      schema(sqlite);
      insertStory(sqlite, {
        id: "old",
        url: `https://arxiv.org/abs/${ARXIV_ID}`,
        ageSec: 5 * 86_400,
      });
      insertStory(sqlite, {
        id: "has-image",
        url: "https://arxiv.org/abs/2511.9999",
        imageUrl: "https://cdn.example/photo.jpg",
      });
      const fetchMock = arxivFetch();
      vi.stubGlobal("fetch", fetchMock);

      await backfillContent(context(sqlite));

      expect(fetchMock).not.toHaveBeenCalled();
      expect(imageOf(sqlite, "old")).toMatchObject({
        image_url: null,
        image_checked_version: null,
      });
    } finally {
      sqlite.close();
    }
  });

  it("reads the original source page of an aggregator story", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      schema(sqlite);
      insertStory(sqlite, {
        id: "hn",
        url: "https://news.ycombinator.com/item?id=1",
        sourceId: "hn",
      });
      sqlite
        .prepare(
          "INSERT INTO item_sources (item_id, position, kind, url) VALUES ('hn', 0, 'source', 'https://blog.example/post')"
        )
        .run();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          String(input) === "https://blog.example/post"
            ? new Response(
                '<html><head><meta property="og:image" content="https://blog.example/cover.jpg"></head></html>',
                { headers: { "content-type": "text/html" } }
              )
            : page("")
        )
      );

      await backfillContent(context(sqlite));

      expect(imageOf(sqlite, "hn").image_url).toBe(
        "https://blog.example/cover.jpg"
      );
    } finally {
      sqlite.close();
    }
  });
});
