import { describe, expect, it } from "vitest";
import { getStory } from "./story-queries";

type Row = Record<string, unknown>;

function makeDb(rows: Row[], opts: { sources?: Row[] } = {}) {
  const stmt = (sql: string) => ({
    sql,
    bind() {
      return this;
    },
    async all() {
      return { results: rows };
    },
  });
  return {
    prepare: (sql: string) => stmt(sql),
    async batch(stmts: { sql: string }[]) {
      return stmts.map((s) =>
        s.sql.includes("item_sources")
          ? { results: opts.sources ?? [] }
          : { results: rows }
      );
    },
  } as unknown as Parameters<typeof getStory>[0];
}

const base: Row = {
  id: "abcdef12deadbeefabcdef12deadbeefabcdef12deadbeefabcdef12deadbeef",
  url: "https://example.com/post",
  title: "A story",
  published_at: 1_700_000_000,
  image_url: "https://img.example.com/a.jpg",
  media_manifest: null,
};

describe("getStory source_lang", () => {
  it("is the stored language, English when the row has none", async () => {
    const vi = await getStory(
      makeDb([{ ...base, source_lang: "vi" }]),
      "abcdef12"
    );
    const en = await getStory(
      makeDb([{ ...base, source_lang: "en" }]),
      "abcdef12"
    );
    const bare = await getStory(makeDb([base]), "abcdef12");
    expect([vi?.source_lang, en?.source_lang, bare?.source_lang]).toEqual([
      "vi",
      "en",
      "en",
    ]);
  });
});

describe("getStory edge cases", () => {
  it("returns null for an id prefix that matches no published story", async () => {
    expect(await getStory(makeDb([]), "00000000")).toBeNull();
  });

  it("returns null when two published stories share the id prefix", async () => {
    const twin = {
      ...base,
      id: "abcdef12cafebabeabcdef12cafebabeabcdef12cafebabeabcdef12cafebabe",
      title: "A different story",
    };
    expect(await getStory(makeDb([base, twin]), "abcdef12")).toBeNull();
  });

  it("empties a source link that is not a public http(s) URL", async () => {
    for (const url of [
      "javascript:alert(1)",
      "not a url",
      "http://127.0.0.1/admin",
      "",
    ]) {
      const item = await getStory(makeDb([{ ...base, url }]), "abcdef12");
      expect(item?.url, url).toBe("");
    }
  });

  it("credits a CDN picture to the blog stored with the story", async () => {
    const item = await getStory(
      makeDb(
        [
          {
            ...base,
            url: "https://www.techmeme.com/261215/p43",
            image_url:
              "https://storage.googleapis.com/gweb-uniblog-publish-prod/images/gemini-decision-2__key-art.width-1300.png",
          },
        ],
        {
          sources: [
            {
              item_id: base.id,
              kind: "source",
              url: "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-decision-2/",
            },
            {
              item_id: base.id,
              kind: "source",
              url: "https://deepmind.google/blog/gemini-decision-2-a-frontier-decision-model/",
            },
          ],
        }
      ),
      "abcdef12"
    );
    expect(item?.image_url).toContain("storage.googleapis.com");
    expect(item?.image_credit).toBe("blog.google");
  });

  it("drops an unusable image instead of exposing it", async () => {
    for (const image_url of ["data:image/png;base64,AAAA", "nope", null]) {
      const item = await getStory(makeDb([{ ...base, image_url }]), "abcdef12");
      expect(item?.image_url, String(image_url)).toBeNull();
    }
  });

  it("keeps the story when a related source link is broken", async () => {
    const item = await getStory(
      makeDb([base], {
        sources: [
          {
            item_id: base.id,
            kind: "source",
            author: "ann",
            posted_at: null,
            quote: null,
            url: "javascript:void(0)",
          },
        ],
      }),
      "abcdef12"
    );
    expect(item?.sources).toHaveLength(1);
    expect(item?.sources[0].url).toBeNull();
  });

  it("marks a missing timestamp as NaN so pages can omit the date", async () => {
    const item = await getStory(
      makeDb([{ ...base, published_at: null }]),
      "abcdef12"
    );
    expect(item).not.toBeNull();
    expect(Number.isFinite(item?.published_at)).toBe(false);
  });
});

describe("getStory for a merged id", () => {
  const canonical: Row = { ...base, id: "c0a0a5f5".padEnd(64, "0") };

  function mergedDb(mergedRows: Row[]) {
    const stmt = (sql: string) => {
      let args: unknown[] = [];
      return {
        sql,
        get args() {
          return args;
        },
        bind(...bound: unknown[]) {
          args = bound;
          return this;
        },
        async all() {
          if (sql.includes("status = 'merged'")) return { results: mergedRows };
          return { results: [] };
        },
      };
    };
    return {
      prepare: (sql: string) => stmt(sql),
      async batch(stmts: { sql: string; args: unknown[] }[]) {
        return stmts.map((s) => {
          if (s.sql.includes("item_sources")) return { results: [] };
          return {
            results: s.args[0] === canonical.id ? [canonical] : [],
          };
        });
      },
    } as unknown as Parameters<typeof getStory>[0];
  }

  it("resolves to the story it was merged into", async () => {
    const item = await getStory(
      mergedDb([{ duplicate_of: canonical.id }]),
      "932a29ca"
    );
    expect(item?.id).toBe(canonical.id);
  });

  it("stays not-found for an unknown or ambiguous prefix", async () => {
    expect(await getStory(mergedDb([]), "932a29ca")).toBeNull();
    expect(
      await getStory(
        mergedDb([{ duplicate_of: canonical.id }, { duplicate_of: "other" }]),
        "93"
      )
    ).toBeNull();
  });
});

describe("getStory content log", () => {
  function contentLogDb(log: Row[] | Error) {
    const prepared: string[] = [];
    const calls = { batch: 0, all: 0 };
    const logResult = () => {
      if (log instanceof Error) throw log;
      return { results: log.map((row) => ({ item_id: base.id, ...row })) };
    };
    const stmt = (sql: string) => {
      prepared.push(sql);
      return {
        sql,
        bind() {
          return this;
        },
        async all() {
          calls.all += 1;
          if (sql.includes("item_content_log")) return logResult();
          return { results: [base] };
        },
      };
    };
    return {
      prepared,
      calls,
      db: {
        prepare: (sql: string) => stmt(sql),
        async batch(stmts: { sql: string }[]) {
          calls.batch += 1;
          return stmts.map((s) => {
            if (s.sql.includes("item_content_log")) return logResult();
            if (s.sql.includes("item_sources")) return { results: [] };
            return { results: [base] };
          });
        },
      } as unknown as Parameters<typeof getStory>[0],
    };
  }

  const edit: Row = {
    field: "title",
    lang: "en",
    before_text: "Old title",
    after_text: "New title",
    reason: "ingest",
    created_at: 1_700_000_002,
  };

  it("reads the story, its sources and its history in one D1 round trip", async () => {
    const { db, calls } = contentLogDb([edit]);
    const item = await getStory(db, "abcdef12");
    expect(item?.content_log).toHaveLength(1);
    expect(calls).toEqual({ batch: 1, all: 0 });
  });

  it("keeps another item's history off the story", async () => {
    const { db } = contentLogDb([{ ...edit, item_id: "f".repeat(64) }]);
    const item = await getStory(db, "abcdef12");
    expect(item?.content_log).toEqual([]);
  });

  it("reads at most 12 rows, newest first, and coerces created_at with Number", async () => {
    const { db, prepared } = contentLogDb([
      {
        field: "title",
        lang: "en",
        before_text: "Old title",
        after_text: "New title",
        reason: "ingest",
        created_at: "1700000002",
      },
      {
        field: "summary",
        lang: "vi",
        before_text: "Tóm tắt cũ",
        after_text: "Tóm tắt mới",
        reason: "backfill",
        created_at: "1700000001",
      },
    ]);
    const item = await getStory(db, "abcdef12");
    const logSql = prepared.find((sql) => sql.includes("item_content_log"));
    expect(logSql).toContain("ORDER BY created_at DESC, id DESC");
    expect(logSql).toContain("LIMIT 12");
    expect(item?.content_log).toEqual([
      {
        field: "title",
        lang: "en",
        before_text: "Old title",
        after_text: "New title",
        reason: "ingest",
        created_at: 1700000002,
      },
      {
        field: "summary",
        lang: "vi",
        before_text: "Tóm tắt cũ",
        after_text: "Tóm tắt mới",
        reason: "backfill",
        created_at: 1700000001,
      },
    ]);
    expect(item?.content_log?.map((entry) => typeof entry.created_at)).toEqual([
      "number",
      "number",
    ]);
  });

  it("omits content_log when the history read fails", async () => {
    const { db } = contentLogDb(new Error("D1_ERROR: network connection lost"));
    const item = await getStory(db, "abcdef12");
    expect(item?.id).toBe(base.id);
    expect(item?.content_log).toBeUndefined();
  });
});

describe("getStory explain and related", () => {
  const GOOD = {
    simple: "Acme published a model anyone can download and run.",
    why: "Teams can host it themselves.",
    terms: [
      { term: "open-weights", definition: "The trained numbers are public." },
    ],
  };
  const related = (over: Row = {}): Row => ({
    item_id: base.id,
    reason: "follow_up",
    org: null,
    id: "f".repeat(64),
    title: "A later story",
    title_vi: null,
    url: "https://example.com/later",
    source_id: "hn",
    published_at: 1_700_100_000,
    category: "Models",
    ...over,
  });

  function extrasDb(explain: Row[], rel: Row[]) {
    const prepared: string[] = [];
    const calls = { batch: 0, all: 0 };
    return {
      prepared,
      calls,
      db: {
        prepare: (sql: string) => {
          prepared.push(sql);
          return {
            sql,
            bind() {
              return this;
            },
            async all() {
              calls.all += 1;
              return { results: [base] };
            },
          };
        },
        async batch(stmts: { sql: string }[]) {
          calls.batch += 1;
          return stmts.map((s) => {
            if (s.sql.includes("story_explain")) return { results: explain };
            if (s.sql.includes("story_related")) return { results: rel };
            if (s.sql.includes("item_content_log")) return { results: [] };
            if (s.sql.includes("item_sources")) return { results: [] };
            return { results: [base] };
          });
        },
      } as unknown as Parameters<typeof getStory>[0],
    };
  }

  it("asks for neither unless told to, so the page loader reads nothing extra", async () => {
    const { db, prepared } = extrasDb([], []);
    const item = await getStory(db, "abcdef12");
    expect(prepared.some((sql) => sql.includes("story_explain"))).toBe(false);
    expect(prepared.some((sql) => sql.includes("story_related"))).toBe(false);
    expect(item?.explain).toBeUndefined();
    expect(item?.related).toBeUndefined();
  });

  it("reads the story, its sources, history, explain and related in one D1 round trip", async () => {
    const { db, calls } = extrasDb([], []);
    await getStory(db, "abcdef12", { explain: true, related: true });
    expect(calls).toEqual({ batch: 1, all: 0 });
  });

  it("leaves explain out when the flag is off, even if rows exist", async () => {
    const { db, prepared } = extrasDb(
      [{ item_id: base.id, lang: "en", body: JSON.stringify(GOOD) }],
      []
    );
    const item = await getStory(db, "abcdef12", { related: true });
    expect(prepared.some((sql) => sql.includes("story_explain"))).toBe(false);
    expect(item?.explain).toBeUndefined();
    expect(item?.related).toEqual([]);
  });

  it("sends {en, vi} with a null for a language with no usable text", async () => {
    const { db } = extrasDb(
      [
        { item_id: base.id, lang: "en", body: JSON.stringify(GOOD) },
        { item_id: base.id, lang: "vi", body: null },
      ],
      []
    );
    const item = await getStory(db, "abcdef12", { explain: true });
    expect(item?.explain).toEqual({ en: GOOD, vi: null });
  });

  it("sends no explain key when the story has no row", async () => {
    const { db } = extrasDb([], []);
    const item = await getStory(db, "abcdef12", { explain: true });
    expect(item).not.toBeNull();
    expect(item?.explain).toBeUndefined();
  });

  it("does not hand out a stored body that is not the shape", async () => {
    const { db } = extrasDb(
      [{ item_id: base.id, lang: "en", body: '{"simple":"x"}' }],
      []
    );
    const item = await getStory(db, "abcdef12", { explain: true });
    expect(item?.explain).toEqual({ en: null, vi: null });
  });

  it("reads related from published stories only, best score first, at most 4", async () => {
    const { db, prepared } = extrasDb([], []);
    await getStory(db, "abcdef12", { related: true });
    const sql = prepared.find((s) => s.includes("story_related")) ?? "";
    expect(sql).toContain("+o.status = 'published'");
    expect(sql).toContain("ORDER BY r.score DESC");
    expect(sql).toContain("LIMIT 4");
  });

  it("maps a related row, naming the company only for same_company", async () => {
    const { db } = extrasDb(
      [],
      [
        related({ reason: "same_company", org: "OpenAI", title_vi: "Tin sau" }),
        related({ id: "e".repeat(64), reason: "same_field", org: "ignored" }),
        related({ id: "d".repeat(64), reason: "made_up" }),
        related({ id: "c".repeat(64), item_id: "0".repeat(64) }),
      ]
    );
    const item = await getStory(db, "abcdef12", { related: true });
    expect(item?.related).toEqual([
      {
        id: "f".repeat(64),
        title: "A later story",
        title_vi: "Tin sau",
        url: "https://example.com/later",
        source_id: "hn",
        published_at: 1_700_100_000,
        category: "Models",
        reason: "same_company",
        org: "OpenAI",
      },
      {
        id: "e".repeat(64),
        title: "A later story",
        title_vi: null,
        url: "https://example.com/later",
        source_id: "hn",
        published_at: 1_700_100_000,
        category: "Models",
        reason: "same_field",
        org: null,
      },
    ]);
  });
});
