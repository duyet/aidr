import { afterEach, describe, expect, it, vi } from "vitest";
import { adminActor, checkAuth } from "../admin/auth.js";
import { isHandlerError } from "../admin/handlers/common.js";
import {
  backfillTags,
  reprocessToday,
  triggerIngest,
} from "../admin/handlers/ingest.js";
import { listItems, pushItems, updateItem } from "../admin/handlers/items.js";
import { deleteSource, upsertSource } from "../admin/handlers/sources.js";
import { getLlmCalls } from "../admin/handlers/status.js";
import { regenerateTldr } from "../admin/handlers/tldr.js";
import { undoUnmerge, unmergeItems } from "../admin/handlers/unmerge.js";
import { handleMcpRequest } from "../admin/mcp.js";
import { sha256Hex } from "../hash.js";
import type { IngestTickResult } from "../ingest-schedule.js";
import * as llmScore from "../llm/score.js";
import * as llmTldr from "../llm/tldr.js";
import * as llmTranslate from "../llm/translate.js";
import { tldrSnapshotDate } from "../tldr.js";
import type { Env } from "../types.js";

const TEST_ACTOR = "test-admin";

vi.mock("../unmerge/load.js", async (orig) => ({
  ...(await orig<typeof import("../unmerge/load.js")>()),
  loadUnmergeSnapshot: vi.fn(async () => ({})),
}));
vi.mock("../unmerge/plan.js", async (orig) => ({
  ...(await orig<typeof import("../unmerge/plan.js")>()),
  parseUnmergePairs: vi.fn(() => ({ pairs: [] })),
  planUnmerge: vi.fn(() => ({ canonicals: [] })),
}));
vi.mock("../unmerge/report.js", () => ({ countUnmerge: vi.fn(() => ({})) }));
vi.mock("../unmerge/apply.js", async (orig) => ({
  ...(await orig<typeof import("../unmerge/apply.js")>()),
  applyUnmerge: vi.fn(async () => ({ batchId: 1234 })),
}));
vi.mock("../unmerge/undo.js", async (orig) => ({
  ...(await orig<typeof import("../unmerge/undo.js")>()),
  loadUndo: vi.fn(async () => ({ records: [{}], state: {} })),
  scopeUndoRecords: vi.fn(() => ({ records: [{}] })),
  planUndo: vi.fn(() => ({})),
  applyUndo: vi.fn(async () => ({ batchId: 5678 })),
}));
vi.mock("../tag-backfill.js", async (orig) => ({
  ...(await orig<typeof import("../tag-backfill.js")>()),
  loadTagBackfill: vi.fn(async () => ({ rows: [], known: {} })),
  planTagBackfill: vi.fn(() => ({ tag: [], noMatch: [], recent: [] })),
  applyTagBackfill: vi.fn(async () => ({ batchId: 9012 })),
}));

class FakeD1 {
  auditRows: { action: string; detail: unknown; actor: unknown }[] = [];
  items = new Map<string, Record<string, unknown>>();
  sources = new Map<string, Record<string, unknown>>();
  translations = new Map<string, Record<string, unknown>>();
  workflowRuns: Record<string, unknown>[] = [];
  llmCalls: Record<string, unknown>[] = [];
  topics = new Map<string, Record<string, unknown>>();
  tldrSnapshots = new Map<string, Record<string, unknown>>();
  contentLog: Record<string, unknown>[] = [];
  statementOrder: string[] = [];

  prepare(sql: string) {
    const db = this;
    const normalized = sql.replace(/\s+/g, " ").trim();
    return {
      bind(...args: unknown[]) {
        return {
          first: async () => db.exec(normalized, args),
          run: async () => db.exec(normalized, args),
          all: async () => db.exec(normalized, args),
        };
      },
      first: async () => db.exec(normalized, []),
      run: async () => db.exec(normalized, []),
      all: async () => db.exec(normalized, []),
    };
  }

  async batch(statements: { run: () => Promise<unknown> }[]) {
    const results = [];
    for (const s of statements) results.push(await s.run());
    return results;
  }

  private exec(sql: string, args: unknown[]): unknown {
    this.statementOrder.push(sql);

    if (sql.startsWith("SELECT id FROM workflow_runs WHERE id = ?")) {
      const [id] = args as [string];
      const row = this.workflowRuns.find((r) => r.id === id);
      return row ? { id: row.id } : null;
    }

    if (
      sql.startsWith("SELECT id FROM workflow_runs") &&
      sql.includes("ORDER BY") &&
      sql.includes("LIMIT 1") &&
      !sql.includes("WHERE")
    ) {
      const normalize = sql.includes("WHEN started_at");
      const epoch = (value: unknown): number => {
        const n = Number(value ?? 0);
        return normalize && n > 1_000_000_000_000 ? n / 1000 : n;
      };
      const rows = [...this.workflowRuns].sort(
        (a: Record<string, unknown>, b: Record<string, unknown>): number => {
          const byStarted = epoch(b.started_at) - epoch(a.started_at);
          if (byStarted !== 0) return byStarted;
          return String(b.id ?? "").localeCompare(String(a.id ?? ""));
        }
      );
      return rows[0] ? { id: rows[0].id } : null;
    }

    if (
      sql.startsWith(
        "SELECT id, title, summary, published_at, source_lang, items.tags, fetched_at, source_id, points, comments, url AS signal_url, COALESCE(merged.members"
      )
    ) {
      const [since] = args as [number];
      return {
        results: [...this.items.values()]
          .filter(
            (row) =>
              row.status === "published" &&
              Number(row.published_at ?? 0) >= since
          )
          .map((row) => ({ ...row, merged_members: "[]" })),
      };
    }

    if (
      sql.startsWith("SELECT id") &&
      sql.includes("FROM items WHERE id = ?")
    ) {
      const [id] = args as [string];
      const row = this.items.get(id);
      if (!row) return null;
      const translation = this.translations.get(`${id}:vi`);
      return {
        id: row.id,
        source_lang: row.source_lang,
        summary: row.summary ?? null,
        summary_vi: translation?.summary ?? null,
      };
    }

    if (sql.startsWith("INSERT INTO item_content_log")) {
      const field = sql.includes("'summary'") ? "summary" : "title";
      const unchanged = (stored: unknown, next: unknown) => {
        const left = stored == null ? "" : String(stored);
        const right = next == null ? "" : String(next);
        return left === right;
      };
      if (sql.includes("FROM items")) {
        const [after, reason, createdAt, id, compared] = args;
        const row = this.items.get(id as string);
        const lang = /SELECT id, '([^']+)'/.exec(sql)?.[1] ?? "en";
        if (row && !unchanged(row[field], compared)) {
          this.contentLog.push({
            item_id: id,
            lang,
            field,
            before_text: row[field] ?? null,
            after_text: after,
            reason,
            created_at: createdAt,
          });
        }
        return { success: true };
      }
      const [after, reason, createdAt, id, lang, compared] = args;
      const row = this.translations.get(`${id}:${lang}`);
      if (row && !unchanged(row[field], compared)) {
        this.contentLog.push({
          item_id: id,
          lang,
          field,
          before_text: row[field] ?? null,
          after_text: after,
          reason,
          created_at: createdAt,
        });
      }
      return { success: true };
    }

    if (sql.startsWith("INSERT INTO items")) {
      const [
        id,
        source_id,
        external_id,
        url,
        title,
        summary,
        published_at,
        fetched_at,
        points,
        comments,
        llm_relevance,
        llm_importance,
        llm_quality,
        category,
        tags,
        rank_score,
        status,
        source_lang = "en",
      ] = args;
      const existing = this.items.get(id as string);
      const row = {
        id,
        source_id,
        external_id,
        url,
        title,
        summary,
        published_at,
        fetched_at,
        points,
        comments,
        llm_relevance,
        llm_importance,
        llm_quality,
        category,
        tags,
        rank_score,
        status,
        source_lang,
      };
      if (existing) {
        Object.assign(existing, {
          title,
          summary,
          points,
          comments,
          category,
          tags,
          status,
          source_lang,
        });
      } else {
        this.items.set(id as string, row);
      }
      return { success: true };
    }

    if (sql.startsWith("INSERT INTO translations")) {
      const [item_id, lang, source_lang, target_lang, title, summary] = args;
      this.translations.set(`${item_id}:${lang}`, {
        item_id,
        lang,
        source_lang,
        target_lang,
        title,
        summary,
      });
      return { success: true };
    }

    if (sql.startsWith("UPDATE translations SET qa_rating = NULL")) {
      const [itemId] = args as [string];
      const row = this.translations.get(`${itemId}:vi`);
      if (row) {
        Object.assign(row, {
          qa_rating: null,
          qa_at: null,
          qa_source_hash: null,
          qa_candidate_hash: null,
          qa_direction: null,
          qa_reviewer_model: null,
          qa_criteria_version: null,
        });
      }
      return { success: true };
    }

    if (sql.startsWith("SELECT * FROM sources")) {
      return { results: Array.from(this.sources.values()) };
    }

    if (sql.startsWith("INSERT INTO sources")) {
      const [id, name, type, config, enabled] = args;
      this.sources.set(id as string, { id, name, type, config, enabled });
      return { success: true };
    }

    if (sql.startsWith("DELETE FROM sources WHERE id = ?")) {
      const [id] = args as [string];
      const changes = this.sources.delete(id) ? 1 : 0;
      return { success: true, meta: { changes } };
    }

    if (sql.startsWith("SELECT * FROM workflow_runs")) {
      return {
        results: [...this.workflowRuns]
          .sort((a, b) => (b.started_at as number) - (a.started_at as number))
          .slice(0, 10),
      };
    }

    if (
      sql.startsWith("SELECT * FROM llm_calls ORDER BY ts DESC LIMIT ?") ||
      (sql.includes("FROM llm_calls") &&
        sql.includes("ORDER BY ts DESC LIMIT ?"))
    ) {
      const [limit] = args as [number];
      return {
        results: [...this.llmCalls]
          .sort((a, b) => (b.ts as number) - (a.ts as number))
          .slice(0, limit),
      };
    }

    if (
      sql.startsWith(
        "SELECT id, title, summary, source_id, points, comments, published_at FROM items WHERE status = 'published' AND published_at >= ?"
      )
    ) {
      const [since] = args as [number];
      return {
        results: Array.from(this.items.values()).filter(
          (row) =>
            row.status === "published" && (row.published_at as number) >= since
        ),
      };
    }

    if (
      sql.startsWith(
        "UPDATE items SET llm_relevance = ?, llm_importance = ?, llm_quality = ?, category = ?"
      )
    ) {
      const [
        llm_relevance,
        llm_importance,
        llm_quality,
        category,
        tags,
        rank_score,
        gateRelevance,
        threshold,
        id,
      ] = args;
      const row = this.items.get(id as string);
      if (row) {
        Object.assign(row, {
          llm_relevance,
          llm_importance,
          llm_quality,
          category,
          tags,
          rank_score,
        });
        if (
          row.status === "published" &&
          (gateRelevance as number) < (threshold as number)
        ) {
          row.status = "rejected";
        }
      }
      return { success: true };
    }

    if (sql.startsWith("SELECT name, canonical FROM topics")) {
      return { results: Array.from(this.topics.values()) };
    }

    if (sql.startsWith("INSERT INTO topics")) {
      const [name, canonical, count, last_seen] = args;
      this.topics.set(name as string, {
        name,
        canonical,
        count,
        last_seen,
      });
      return { success: true };
    }

    if (
      sql.startsWith(
        "SELECT date, created_at FROM tldr_snapshots WHERE date = ?"
      ) ||
      sql.startsWith(
        "SELECT date, created_at, bullets_en, bullets_vi, fallback FROM tldr_snapshots WHERE date = ?"
      )
    ) {
      const [date] = args as [string];
      const row = this.tldrSnapshots.get(date);
      return row
        ? {
            date: row.date,
            created_at: row.created_at ?? 0,
            bullets_en: row.bullets_en ?? "[]",
            bullets_vi: row.bullets_vi ?? "[]",
            fallback: row.fallback ?? null,
          }
        : null;
    }

    if (sql.startsWith("DELETE FROM tldr_snapshots WHERE date = ?")) {
      const [date] = args as [string];
      this.tldrSnapshots.delete(date);
      return { success: true };
    }

    // The TL;DR top-items read; match its shape, not its exact column list.
    if (/^SELECT i\.id,.*tr\.title AS title_vi/s.test(sql)) {
      const [since] = args as [number];
      return {
        results: Array.from(this.items.values())
          .filter(
            (row) =>
              row.status === "published" &&
              (row.published_at as number) >= since
          )
          .sort((a, b) => (b.rank_score as number) - (a.rank_score as number)),
      };
    }

    if (sql.startsWith("INSERT INTO tldr_snapshots")) {
      const [date, bullets_en, bullets_vi, created_at] = args;
      this.tldrSnapshots.set(date as string, {
        date,
        bullets_en,
        bullets_vi,
        created_at,
      });
      return { success: true };
    }

    if (
      sql.startsWith("SELECT id, source_id, title, url, status, published_at")
    ) {
      const [limit] = args as [number];
      return {
        results: Array.from(this.items.values())
          .sort(
            (a, b) => (b.published_at as number) - (a.published_at as number)
          )
          .slice(0, limit),
      };
    }

    if (
      sql.startsWith(
        "SELECT id, published_at, llm_relevance, llm_importance, llm_quality, category, source_id, points, comments, url AS signal_url, COALESCE(merged.members"
      )
    ) {
      const [id] = args as [string];
      const row = this.items.get(id);
      return row ? { ...row, merged_members: "[]" } : null;
    }

    if (sql.startsWith("UPDATE items SET status = ? WHERE id = ?")) {
      const [status, id] = args as [string, string];
      const row = this.items.get(id);
      if (row) row.status = status;
      return { success: true };
    }

    if (
      sql.startsWith(
        "UPDATE items SET llm_relevance = ?, llm_importance = ?, llm_quality = ?, rank_score = ? WHERE id = ?"
      )
    ) {
      const [llm_relevance, llm_importance, llm_quality, rank_score, id] =
        args as [number, number, number, number, string];
      const row = this.items.get(id);
      if (row) {
        Object.assign(row, {
          llm_relevance,
          llm_importance,
          llm_quality,
          rank_score,
        });
      }
      return { success: true };
    }

    if (sql.startsWith("SELECT * FROM items WHERE id = ?")) {
      const [id] = args as [string];
      return this.items.get(id) ?? null;
    }

    if (
      sql.startsWith(
        "SELECT date, created_at FROM tldr_snapshots ORDER BY date DESC"
      )
    ) {
      const rows = Array.from(this.tldrSnapshots.values()).sort((a, b) =>
        String(b.date).localeCompare(String(a.date))
      );
      return rows[0] ?? null;
    }

    if (sql.startsWith("SELECT channel, item_id")) {
      return { results: [] };
    }

    if (sql.startsWith("INSERT INTO workflow_runs")) {
      const [
        id,
        started_at,
        finished_at,
        items_fetched,
        items_new,
        error,
        stats,
      ] = args as [
        string,
        number,
        number,
        number,
        number,
        string | null,
        string | null,
      ];
      const existing = this.workflowRuns.find((r) => r.id === id);
      const row = {
        id,
        started_at,
        finished_at,
        items_fetched,
        items_new,
        error,
        stats,
      };
      if (existing) Object.assign(existing, row);
      else this.workflowRuns.push(row);
      return {
        success: true,
        id,
        started_at,
        results: [{ id, started_at }],
        meta: { changes: 1, rows_written: 1 },
      };
    }

    if (sql.startsWith("INSERT INTO admin_audit")) {
      const [, action, detail, actor] = args;
      this.auditRows.push({ action: action as string, detail, actor });
      return { success: true };
    }

    if (sql.startsWith("SELECT ts, action, detail, actor FROM admin_audit")) {
      return { results: [] };
    }

    if (sql.startsWith("SELECT status, COUNT(*)")) {
      const counts = new Map<string, number>();
      for (const item of this.items.values()) {
        const status = item.status as string;
        counts.set(status, (counts.get(status) ?? 0) + 1);
      }
      return {
        results: Array.from(counts.entries()).map(([status, c]) => ({
          status,
          c,
        })),
      };
    }

    throw new Error(`unhandled SQL in FakeD1: ${sql}`);
  }
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: new FakeD1() as unknown as D1Database,
    NEWS_INGEST: {
      create: vi.fn().mockResolvedValue({ id: "wf-123" }),
    } as unknown as Workflow,
    ANYROUTER_BASE_URL: "https://anyrouter.dev/api/v1",
    ANYROUTER_MODEL: "test-model",
    ANYROUTER_API_KEY: "test-key",
    NEWS_ADMIN_TOKEN: "secret-token",
    ...overrides,
  };
}

describe("checkAuth", () => {
  it("returns 500 when admin API is disabled (no token configured)", async () => {
    const env = makeEnv({ NEWS_ADMIN_TOKEN: "" });
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer whatever" },
    });
    const res = checkAuth(req, env);
    expect(res?.status).toBe(500);
    expect(await res?.json()).toEqual({ error: "admin API disabled" });
  });

  it("returns 401 on wrong bearer token", () => {
    const env = makeEnv();
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    const res = checkAuth(req, env);
    expect(res?.status).toBe(401);
  });

  it("returns null (pass) on correct bearer token", () => {
    const env = makeEnv();
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(checkAuth(req, env)).toBeNull();
  });

  it("returns a stable actor label for queue audit records", async () => {
    const env = makeEnv();
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(await adminActor(req, env)).toBe("admin-token");
    expect(await adminActor(new Request("https://x/"), env)).toBeNull();
  });
});

describe("sha256Hex", () => {
  it("is stable for the same input across calls", async () => {
    const a = await sha256Hex("https://example.com/a");
    const b = await sha256Hex("https://example.com/a");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("pushItems", () => {
  it("sets status 'new' when no score fields are given", async () => {
    const env = makeEnv();
    const result = await pushItems(
      env,
      {
        url: "https://example.com/1",
        title: "Item one",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
    if (isHandlerError(result)) throw new Error("unreachable");
    expect(result.inserted).toBe(1);
    expect(result.updated).toBe(0);
    const id = await sha256Hex("https://example.com/1");
    expect((env.DB as unknown as FakeD1).items.get(id)?.status).toBe("new");
  });

  it("sets status 'published' when relevance/importance/quality given", async () => {
    const env = makeEnv();
    await pushItems(
      env,
      {
        url: "https://example.com/2",
        title: "Item two",
        relevance: 0.9,
        importance: 7,
        quality: 8,
      },
      TEST_ACTOR
    );
    const id = await sha256Hex("https://example.com/2");
    expect((env.DB as unknown as FakeD1).items.get(id)?.status).toBe(
      "published"
    );
  });

  it("reports correct inserted/updated counts for array input", async () => {
    const env = makeEnv();
    const first = await pushItems(
      env,
      [
        { url: "https://example.com/a", title: "A" },
        { url: "https://example.com/b", title: "B" },
      ],
      TEST_ACTOR
    );
    if (isHandlerError(first)) throw new Error("unreachable");
    expect(first.inserted).toBe(2);
    expect(first.updated).toBe(0);

    const second = await pushItems(
      env,
      [
        { url: "https://example.com/a", title: "A updated" },
        { url: "https://example.com/c", title: "C" },
      ],
      TEST_ACTOR
    );
    if (isHandlerError(second)) throw new Error("unreachable");
    expect(second.inserted).toBe(1);
    expect(second.updated).toBe(1);
  });

  it("persists explicit VI source metadata for the reverse review path", async () => {
    const env = makeEnv();
    const result = await pushItems(
      env,
      {
        url: "https://example.com/vi-source",
        title: "Một nguồn tiếng Việt",
        source_lang: "vi",
        title_vi: "Một nguồn tiếng Việt",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
    const id = await sha256Hex("https://example.com/vi-source");
    const db = env.DB as unknown as FakeD1;
    expect(db.items.get(id)?.source_lang).toBe("vi");
    expect(db.translations.get(`${id}:vi`)?.source_lang).toBe("vi");
  });

  it("preserves an existing VI source when an admin update omits metadata", async () => {
    const env = makeEnv();
    const first = await pushItems(
      env,
      {
        url: "https://example.com/vi-preserve",
        title: "Nguồn tiếng Việt",
        source_lang: "vi",
        title_vi: "Nguồn tiếng Việt",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(first)).toBe(false);
    const second = await pushItems(
      env,
      {
        url: "https://example.com/vi-preserve",
        title: "Nguồn tiếng Việt cập nhật",
        title_vi: "Nguồn tiếng Việt cập nhật",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(second)).toBe(false);
    const id = await sha256Hex("https://example.com/vi-preserve");
    expect((env.DB as unknown as FakeD1).items.get(id)?.source_lang).toBe("vi");
    expect(
      (env.DB as unknown as FakeD1).translations.get(`${id}:vi`)?.source_lang
    ).toBe("vi");
  });

  it("logs a changed Vietnamese title before the upsert and skips a repeat", async () => {
    const env = makeEnv();
    const url = "https://example.com/vi-log";
    const first = await pushItems(
      env,
      {
        url,
        title: "English title",
        summary: "Keep this",
        source_lang: "vi",
        title_vi: "Tiêu đề cũ",
        summary_vi: "Tóm tắt giữ",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(first)).toBe(false);
    const id = await sha256Hex(url);
    const db = env.DB as unknown as FakeD1;
    expect(db.contentLog).toEqual([]);

    db.statementOrder = [];
    const second = await pushItems(
      env,
      {
        url,
        title: "English title",
        title_vi: "Tiêu đề mới",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(second)).toBe(false);
    const titleLog = db.statementOrder.findIndex(
      (sql) => sql.includes("FROM translations") && sql.includes("'title'")
    );
    const translationUpsert = db.statementOrder.findIndex((sql) =>
      sql.startsWith("INSERT INTO translations")
    );
    const itemLog = db.statementOrder.findIndex(
      (sql) => sql.includes("FROM items") && sql.includes("'title'")
    );
    const itemUpsert = db.statementOrder.findIndex((sql) =>
      sql.startsWith("INSERT INTO items")
    );
    expect(titleLog).toBeGreaterThanOrEqual(0);
    expect(titleLog).toBeLessThan(translationUpsert);
    expect(itemLog).toBeGreaterThanOrEqual(0);
    expect(itemLog).toBeLessThan(itemUpsert);
    expect(db.statementOrder[itemLog]).toContain("SELECT id, 'vi', 'title'");
    expect(db.contentLog).toEqual([
      expect.objectContaining({
        item_id: id,
        lang: "vi",
        field: "title",
        before_text: "Tiêu đề cũ",
        after_text: "Tiêu đề mới",
        reason: "admin",
      }),
    ]);
    expect(db.items.get(id)?.summary).toBe("Keep this");
    expect(db.translations.get(`${id}:vi`)?.summary).toBe("Tóm tắt giữ");
    expect(db.translations.get(`${id}:vi`)?.title).toBe("Tiêu đề mới");

    const logged = db.contentLog.length;
    const third = await pushItems(
      env,
      {
        url,
        title: "English title",
        title_vi: "Tiêu đề mới",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(third)).toBe(false);
    expect(db.contentLog).toHaveLength(logged);
  });

  it("stores published_at as epoch seconds", async () => {
    // A raw Date.now() write is milliseconds and lands outside the day archive.
    const nowMs = 1_786_847_892_625;
    const seconds = 1_786_847_892;
    vi.spyOn(Date, "now").mockReturnValue(nowMs);
    try {
      const env = makeEnv();
      const db = env.DB as unknown as FakeD1;
      const storedAt = async (url: string) =>
        db.items.get(await sha256Hex(url))?.published_at;

      const omitted = await pushItems(
        env,
        {
          url: "https://example.com/pub-default",
          title: "Default clock",
        },
        TEST_ACTOR
      );
      const millis = await pushItems(
        env,
        {
          url: "https://example.com/pub-ms",
          title: "Millisecond stamp",
          published_at: nowMs,
        },
        TEST_ACTOR
      );
      const already = await pushItems(
        env,
        {
          url: "https://example.com/pub-sec",
          title: "Second stamp",
          published_at: seconds,
        },
        TEST_ACTOR
      );
      expect(isHandlerError(omitted)).toBe(false);
      expect(isHandlerError(millis)).toBe(false);
      expect(isHandlerError(already)).toBe(false);
      expect(await storedAt("https://example.com/pub-default")).toBe(seconds);
      expect(await storedAt("https://example.com/pub-ms")).toBe(seconds);
      expect(await storedAt("https://example.com/pub-sec")).toBe(seconds);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("stores fetched_at as epoch seconds", async () => {
    const nowMs = 1_786_847_892_625;
    vi.spyOn(Date, "now").mockReturnValue(nowMs);
    try {
      const env = makeEnv();
      const db = env.DB as unknown as FakeD1;
      await pushItems(
        env,
        { url: "https://example.com/fetched", title: "t" },
        TEST_ACTOR
      );
      expect(
        db.items.get(await sha256Hex("https://example.com/fetched"))?.fetched_at
      ).toBe(1_786_847_892);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("rejects items missing url or title", async () => {
    const env = makeEnv();
    const result = await pushItems(
      env,
      { url: "", title: "no url" },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(true);
    const invalidLanguage = await pushItems(
      env,
      {
        url: "https://example.com/invalid-language",
        title: "Invalid language",
        source_lang: "fr" as "en",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(invalidLanguage)).toBe(true);
  });
});

describe("upsertSource", () => {
  it("rejects a type that is neither registered nor 'push'", async () => {
    const env = makeEnv();
    const result = await upsertSource(
      env,
      "custom",
      {
        name: "Custom",
        type: "not-a-real-adapter",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(true);
  });

  it("accepts the 'push' pseudo-type", async () => {
    const env = makeEnv();
    const result = await upsertSource(
      env,
      "external",
      {
        name: "External pusher",
        type: "push",
      },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
  });

  it("accepts registered adapter types", async () => {
    const env = makeEnv();
    const result = await upsertSource(
      env,
      "hn2",
      {
        name: "HN mirror",
        type: "hn",
        config: { query: "AI" },
      },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
  });
});

describe("deleteSource", () => {
  it("returns ok when the id deleted a row", async () => {
    const env = makeEnv();
    const db = env.DB as unknown as FakeD1;
    db.sources.set("src-1", { id: "src-1" });

    const result = await deleteSource(env, "src-1", TEST_ACTOR);
    expect(isHandlerError(result)).toBe(false);
    expect(result).toEqual({ ok: true, id: "src-1" });
    expect(db.sources.has("src-1")).toBe(false);
  });

  it("returns 404 when no source matches the id", async () => {
    const env = makeEnv();
    const result = await deleteSource(env, "missing", TEST_ACTOR);
    expect(isHandlerError(result)).toBe(true);
    if (!isHandlerError(result)) throw new Error("unreachable");
    expect(result.status).toBe(404);
    expect(result.error).toBe("source not found");
  });
});

describe("getLlmCalls", () => {
  function seed(env: Env, n: number): void {
    const db = env.DB as unknown as FakeD1;
    for (let i = 0; i < n; i++) {
      db.llmCalls.push({
        id: i + 1,
        ts: i,
        task: "score",
        model: "test-model",
        ok: 1,
        tokens: 10,
        duration_ms: 5,
        error: null,
        prompt_chars: 100,
        response_snippet: "snippet",
      });
    }
  }

  it("returns rows newest-first", async () => {
    const env = makeEnv();
    seed(env, 3);

    const result = await getLlmCalls(env);
    expect(result.calls.map((c: any) => c.ts)).toEqual([2, 1, 0]);
  });

  it("redacts legacy provider diagnostics and omits response snippets", async () => {
    const env = makeEnv();
    (env.DB as unknown as FakeD1).llmCalls.push({
      id: 1,
      ts: 1,
      task: "translate",
      model: "test-model",
      ok: 0,
      tokens: 0,
      duration_ms: 5,
      error: "Bearer sk-live-secret https://provider.test/raw",
      prompt_chars: 100,
      response_snippet: "raw provider response",
    });

    const result = await getLlmCalls(env);
    expect(result.calls[0]).toMatchObject({
      error: "Provider request failed",
    });
    expect(
      (result.calls[0] as { response_snippet?: unknown }).response_snippet
    ).toBeNull();
    expect(JSON.stringify(result)).not.toContain("sk-live-secret");
    expect(JSON.stringify(result)).not.toContain("raw provider response");
  });

  it("defaults to a limit of 100", async () => {
    const env = makeEnv();
    seed(env, 150);

    const result = await getLlmCalls(env);
    expect(result.calls).toHaveLength(100);
  });

  it("respects an explicit limit", async () => {
    const env = makeEnv();
    seed(env, 10);

    const result = await getLlmCalls(env, "5");
    expect(result.calls).toHaveLength(5);
  });

  it("caps the limit at 500 even when a larger value is requested", async () => {
    const env = makeEnv();
    seed(env, 600);

    const result = await getLlmCalls(env, "10000");
    expect(result.calls).toHaveLength(500);
  });

  it("redacts diagnostics and omits response snippets", async () => {
    const env = makeEnv();
    (env.DB as unknown as FakeD1).llmCalls.push({
      ts: 1,
      task: "score",
      model: "test-model",
      ok: 0,
      tokens: 0,
      duration_ms: 5,
      error: "Bearer sk-live-secret https://provider.test/raw",
      prompt_chars: 100,
      response_snippet: "raw provider response",
    });

    const result = await getLlmCalls(env);
    expect(result.calls[0]).toMatchObject({
      error: "Provider request failed",
      error_code: "provider_error",
    });
    expect(result.calls[0]).not.toHaveProperty("response_snippet");
    expect(JSON.stringify(result)).not.toContain("sk-live-secret");
    expect(JSON.stringify(result)).not.toContain("raw provider response");
  });

  it("falls back to the default for a non-numeric limit", async () => {
    const env = makeEnv();
    seed(env, 150);

    const result = await getLlmCalls(env, "not-a-number");
    expect(result.calls).toHaveLength(100);
  });
});

describe("reprocessToday", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function seedPublished(env: Env, id: string, publishedAt: number): void {
    const db = env.DB as unknown as FakeD1;
    db.items.set(id, {
      id,
      source_id: "hn",
      external_id: null,
      url: `https://example.com/${id}`,
      title: `Title ${id}`,
      summary: "summary",
      published_at: publishedAt,
      fetched_at: publishedAt,
      points: 10,
      comments: 2,
      llm_relevance: 0.5,
      llm_importance: 5,
      llm_quality: 5,
      category: null,
      tags: "[]",
      rank_score: 1,
      status: "published",
    });
  }

  it("updates existing item rows in place without inserting duplicates", async () => {
    const env = makeEnv();
    const todaySec = Math.floor(Date.now() / 1000);
    seedPublished(env, "item-1", todaySec);

    vi.spyOn(llmScore, "scoreItems").mockResolvedValue([
      {
        i: 0,
        relevance: 0.9,
        importance: 8,
        quality: 7,
        category: "Models",
        tags: [],
        tokens: 10,
      },
    ]);

    const result = await reprocessToday(env, { steps: ["score"] }, TEST_ACTOR);
    expect(isHandlerError(result)).toBe(false);
    if (isHandlerError(result)) throw new Error("unreachable");
    expect(result.processed).toBe(1);
    expect(result.scored).toBe(1);

    const db = env.DB as unknown as FakeD1;
    expect(db.items.size).toBe(1);
    const row = db.items.get("item-1");
    expect(row?.llm_importance).toBe(8);
    expect(row?.category).toBe("Models");
  });

  it("hides a story the rescore finds below the relevance threshold", async () => {
    const env = makeEnv();
    const todaySec = Math.floor(Date.now() / 1000);
    seedPublished(env, "keep", todaySec);
    seedPublished(env, "drop", todaySec);
    vi.spyOn(llmScore, "scoreItems").mockImplementation(async (_env, items) =>
      items.map(({ i }) => ({
        i,
        relevance: i === 0 ? 0.9 : 0.1,
        importance: 6,
        quality: 6,
        category: "Models",
        tags: [],
        tokens: 1,
      }))
    );

    await reprocessToday(env, { steps: ["score"] }, TEST_ACTOR);

    const db = env.DB as unknown as FakeD1;
    expect(db.items.get("keep")?.status).toBe("published");
    expect(db.items.get("drop")?.status).toBe("rejected");
  });

  it("upserts translations by item id via reprocess without duplicates", async () => {
    const env = makeEnv();
    const todaySec = Math.floor(Date.now() / 1000);
    seedPublished(env, "item-2", todaySec);

    vi.spyOn(llmTranslate, "translateItems").mockResolvedValue([
      { i: 0, title: "Tiêu đề", summary: "Tóm tắt", tokens: 5, model: "m/a" },
    ]);

    const result = await reprocessToday(
      env,
      { steps: ["translate"] },
      TEST_ACTOR
    );
    if (isHandlerError(result)) throw new Error("unreachable");
    expect(result.translated).toBe(1);

    const db = env.DB as unknown as FakeD1;
    expect(db.translations.size).toBe(1);
    expect(db.translations.get("item-2:vi")?.title).toBe("Tiêu đề");
  });

  it("returns 409 when called while already running", async () => {
    const env = makeEnv();
    const todaySec = Math.floor(Date.now() / 1000);
    seedPublished(env, "item-3", todaySec);

    let resolveScore!: (v: unknown) => void;
    vi.spyOn(llmScore, "scoreItems").mockReturnValue(
      new Promise((resolve) => {
        resolveScore = resolve;
      }) as any
    );

    const first = reprocessToday(env, { steps: ["score"] }, TEST_ACTOR);
    const second = await reprocessToday(env, { steps: ["score"] }, TEST_ACTOR);
    expect(isHandlerError(second)).toBe(true);
    if (!isHandlerError(second)) throw new Error("unreachable");
    expect(second.status).toBe(409);
    expect(second.error).toBe("reprocess already running");

    resolveScore([]);
    await first;
  });
});

describe("regenerateTldr", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rewrites today's snapshot in place", async () => {
    const env = makeEnv();
    const db = env.DB as unknown as FakeD1;
    const today = tldrSnapshotDate();
    db.tldrSnapshots.set(today, {
      date: today,
      bullets_en: "[]",
      bullets_vi: "[]",
      created_at: 1,
    });
    db.items.set("t1", {
      id: "t1",
      title: "Top story",
      summary: "s",
      status: "published",
      published_at: Math.floor(Date.now() / 1000),
      rank_score: 10,
    });

    vi.spyOn(llmTldr, "generateTldr").mockResolvedValue({
      bullets_en: [{ text: "bullet", item_ids: ["t1"] }],
      bullets_vi: [{ text: "Tin nổi bật hôm nay", item_ids: ["t1"] }],
      tokens: 3,
    });

    const result = await regenerateTldr(env);
    expect(result).toMatchObject({ generated: true, written: true });
    expect(db.tldrSnapshots.has(today)).toBe(true);
    expect(
      JSON.parse(db.tldrSnapshots.get(today)?.bullets_en as string)
    ).toEqual([{ text: "bullet", item_ids: ["t1"] }]);
  });
});

describe("listItems", () => {
  function seed(env: Env, id: string, publishedAt: number): void {
    const db = env.DB as unknown as FakeD1;
    db.items.set(id, {
      id,
      source_id: "hn",
      external_id: null,
      url: `https://example.com/${id}`,
      title: `Title ${id}`,
      summary: "summary",
      published_at: publishedAt,
      fetched_at: publishedAt,
      points: 10,
      comments: 2,
      llm_relevance: 0.5,
      llm_importance: 5,
      llm_quality: 5,
      category: null,
      tags: "[]",
      rank_score: 1,
      status: "published",
    });
  }

  it("returns rows newest-first across all statuses", async () => {
    const env = makeEnv();
    seed(env, "a", 100);
    seed(env, "b", 300);
    seed(env, "c", 200);
    (env.DB as unknown as FakeD1).items.get("a")!.status = "rejected";

    const result = await listItems(env);
    expect(result.items.map((i: any) => i.id)).toEqual(["b", "c", "a"]);
  });

  it("caps the limit at 200", async () => {
    const env = makeEnv();
    for (let i = 0; i < 250; i++) seed(env, `id-${i}`, i);

    const result = await listItems(env, "1000");
    expect(result.items).toHaveLength(200);
  });
});

describe("updateItem", () => {
  function seed(env: Env, id: string): void {
    const db = env.DB as unknown as FakeD1;
    db.items.set(id, {
      id,
      source_id: "hn",
      external_id: null,
      url: `https://example.com/${id}`,
      title: `Title ${id}`,
      summary: "summary",
      published_at: Math.floor(Date.now() / 1000),
      fetched_at: Math.floor(Date.now() / 1000),
      points: 10,
      comments: 2,
      llm_relevance: 0.5,
      llm_importance: 5,
      llm_quality: 5,
      category: null,
      tags: "[]",
      rank_score: 1,
      status: "published",
    });
  }

  it("returns 404 for an unknown id", async () => {
    const env = makeEnv();
    const result = await updateItem(
      env,
      { id: "missing", action: "reject" },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(true);
    if (!isHandlerError(result)) throw new Error("unreachable");
    expect(result.status).toBe(404);
  });

  it("reject sets status to rejected", async () => {
    const env = makeEnv();
    seed(env, "item-1");
    const result = await updateItem(
      env,
      { id: "item-1", action: "reject" },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
    expect((env.DB as unknown as FakeD1).items.get("item-1")?.status).toBe(
      "rejected"
    );
  });

  it("restore sets status back to published", async () => {
    const env = makeEnv();
    seed(env, "item-2");
    (env.DB as unknown as FakeD1).items.get("item-2")!.status = "rejected";
    const result = await updateItem(
      env,
      { id: "item-2", action: "restore" },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
    expect((env.DB as unknown as FakeD1).items.get("item-2")?.status).toBe(
      "published"
    );
  });

  it("rate clamps importance/quality and recomputes rank_score", async () => {
    const env = makeEnv();
    seed(env, "item-3");
    const result = await updateItem(
      env,
      {
        id: "item-3",
        action: "rate",
        importance: 99,
        quality: -5,
      },
      TEST_ACTOR
    );
    expect(isHandlerError(result)).toBe(false);
    const row = (env.DB as unknown as FakeD1).items.get("item-3");
    expect(row?.llm_importance).toBe(10);
    expect(row?.llm_quality).toBe(0);
    expect(row?.rank_score).not.toBe(1);
  });

  it("rate reads numeric strings and null as numbers, as JSON callers send them", async () => {
    const env = makeEnv();
    seed(env, "item-4");
    await updateItem(
      env,
      {
        id: "item-4",
        action: "rate",
        importance: "7",
        quality: null,
        relevance: "2",
      },
      TEST_ACTOR
    );
    const row = (env.DB as unknown as FakeD1).items.get("item-4");
    expect(row?.llm_importance).toBe(7);
    expect(row?.llm_quality).toBe(0);
    expect(row?.llm_relevance).toBe(1);
  });
});

describe("triggerIngest", () => {
  it("creates a workflow instance when no scheduler is bound", async () => {
    const env = makeEnv();
    const result = (await triggerIngest(env)) as IngestTickResult;
    expect(result.skipped).toBe(false);
    expect(result.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(env.NEWS_INGEST.create).toHaveBeenCalledWith({ id: result.id });
    const runs = (env.DB as unknown as FakeD1).workflowRuns;
    expect(runs).toHaveLength(1);
    expect(runs[0]?.id).toBe(result.id);
  });

  it("returns a skipped tick from the scheduler without creating a workflow", async () => {
    const create = vi.fn();
    const canStart = vi.fn().mockResolvedValue({
      id: null,
      skipped: true,
      reason: "ran recently",
    });
    const startInstance = vi.fn();
    const env = makeEnv({
      NEWS_INGEST: { create } as unknown as Workflow,
      NEWS_INGEST_SCHEDULER: {
        idFromName: () => "id",
        get: () => ({
          tick: vi.fn(),
          canStart,
          startInstance,
          markStarted: vi.fn(),
          ensureArmed: vi.fn(),
        }),
      } as unknown as DurableObjectNamespace,
    });
    const result = (await triggerIngest(env)) as IngestTickResult;
    expect(result).toEqual({
      id: null,
      skipped: true,
      reason: "ran recently",
    });
    expect(create).not.toHaveBeenCalled();
    expect(startInstance).not.toHaveBeenCalled();
    expect((env.DB as unknown as FakeD1).workflowRuns).toHaveLength(0);
  });

  it("persists workflow_runs before Worker create({ id }) when force is set", async () => {
    const canStart = vi.fn().mockResolvedValue({
      id: null,
      skipped: false,
    });
    const startInstance = vi.fn();
    const markStarted = vi.fn();
    const create = vi.fn(async (opts?: { id?: string }) => ({
      id: opts?.id,
    }));
    const env = makeEnv({
      NEWS_INGEST: { create } as unknown as Workflow,
      NEWS_INGEST_SCHEDULER: {
        idFromName: () => "id",
        get: () => ({
          tick: vi.fn(),
          canStart,
          startInstance,
          markStarted,
          ensureArmed: vi.fn(),
        }),
      } as unknown as DurableObjectNamespace,
    });
    const result = (await triggerIngest(env, {
      force: true,
    })) as IngestTickResult;
    expect(canStart).toHaveBeenCalledWith({ force: true });
    expect(result.skipped).toBe(false);
    expect(startInstance).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith({ id: result.id });
    expect(markStarted).toHaveBeenCalledWith(result.id);
    const runs = (env.DB as unknown as FakeD1).workflowRuns;
    expect(runs).toHaveLength(1);
    expect(runs[0]?.id).toBe(result.id);
  });

  it("force persist beats a leftover millisecond lastRun row", async () => {
    const leftover = "42d830a9-689c-4e9a-9e91-98e812016b97";
    const env = makeEnv();
    (env.DB as unknown as FakeD1).workflowRuns.push({
      id: leftover,
      started_at: 1_787_761_102_000,
      finished_at: 1_787_761_102_000,
      items_fetched: 0,
      items_new: 0,
      error: null,
      stats: "{}",
    });
    const result = (await triggerIngest(env, {
      force: true,
    })) as IngestTickResult;
    expect(result.skipped).toBe(false);
    expect(result.id).not.toBe(leftover);
    const runs = (env.DB as unknown as FakeD1).workflowRuns;
    const last = [...runs].sort((a, b) => {
      const epoch = (value: unknown): number => {
        const n = Number(value ?? 0);
        return n > 1_000_000_000_000 ? n / 1000 : n;
      };
      return epoch(b.started_at) - epoch(a.started_at);
    })[0];
    expect(last?.id).toBe(result.id);
  });
});

describe("admin audit actor", () => {
  const actor = "clerk:user_1";
  const audit = (env: Env) => (env.DB as unknown as FakeD1).auditRows;

  it("pushItems records the actor", async () => {
    const env = makeEnv();
    await pushItems(env, { url: "https://e.x/a", title: "A" }, actor);
    expect(audit(env)).toEqual([
      { action: "items.push", detail: "inserted=1 updated=0", actor },
    ]);
  });

  it("pushItems rejected input leaves no audit row", async () => {
    const env = makeEnv();
    await pushItems(env, [], actor);
    expect(audit(env)).toEqual([]);
  });

  it("upsertSource and deleteSource record the actor", async () => {
    const env = makeEnv();
    await upsertSource(env, "s1", { name: "S", type: "push" }, actor);
    await deleteSource(env, "s1", actor);
    expect(audit(env)).toEqual([
      { action: "sources.upsert", detail: "s1", actor },
      { action: "sources.delete", detail: "s1", actor },
    ]);
  });

  it("deleteSource of a missing id leaves no audit row", async () => {
    const env = makeEnv();
    await deleteSource(env, "missing", actor);
    expect(audit(env)).toEqual([]);
  });

  it("updateItem records the actor, id and action", async () => {
    const env = makeEnv();
    (env.DB as unknown as FakeD1).items.set("i1", {
      id: "i1",
      published_at: 1,
      status: "published",
      tags: "[]",
    });
    await updateItem(env, { id: "i1", action: "reject" }, actor);
    expect(audit(env)).toEqual([
      { action: "items.update", detail: "i1 reject", actor },
    ]);
  });

  it("reprocessToday records the actor", async () => {
    const env = makeEnv();
    await reprocessToday(env, { steps: [] }, actor);
    expect(audit(env)).toEqual([
      {
        action: "reprocess.today",
        detail: "processed=0 scored=0 translated=0",
        actor,
      },
    ]);
  });

  it("unmerge, undo and tag backfill record the actor only when applied", async () => {
    const env = makeEnv();
    await unmergeItems(env, { pairs: [{}], dryRun: true }, actor);
    await backfillTags(env, {}, actor);
    expect(audit(env)).toEqual([]);

    await unmergeItems(env, { pairs: [{}], dryRun: false }, actor);
    await undoUnmerge(env, { batchId: 1234, dryRun: false }, actor);
    await backfillTags(env, { dryRun: false }, actor);
    expect(audit(env)).toEqual([
      { action: "unmerge.apply", detail: "batch=1234", actor },
      { action: "unmerge.undo", detail: "batch=1234", actor },
      { action: "tags.backfill", detail: "batch=9012", actor },
    ]);
  });
});

describe("MCP server", () => {
  const url = "https://news.duyet.net/api/mcp";

  it("tools/list returns the read tools plus the 6 admin tools for an admin", async () => {
    const env = makeEnv();
    const req = new Request(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const res = await handleMcpRequest(req, env);
    const json = (await res.json()) as any;
    const names: string[] = json.result.tools.map((t: any) => t.name);
    for (const adminTool of [
      "push_items",
      "list_sources",
      "upsert_source",
      "delete_source",
      "trigger_ingest",
      "get_status",
      "get_diagnostics",
    ]) {
      expect(names).toContain(adminTool);
    }
    for (const readTool of [
      "latest_ai_news",
      "search_news",
      "get_story",
      "get_ai_digest",
    ]) {
      expect(names.filter((name) => name === readTool)).toHaveLength(1);
    }
    expect(new Set(names).size).toBe(names.length);
  });

  it("tools/call push_items happy path", async () => {
    const env = makeEnv();
    const req = new Request(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "push_items",
          arguments: {
            items: { url: "https://example.com/mcp", title: "Via MCP" },
          },
        },
      }),
    });
    const res = await handleMcpRequest(req, env);
    const json = (await res.json()) as any;
    const payload = JSON.parse(json.result.content[0].text);
    expect(payload.inserted).toBe(1);
  });

  it("tools/call get_status happy path", async () => {
    const env = makeEnv();
    await pushItems(
      env,
      {
        url: "https://example.com/status-check",
        title: "X",
      },
      TEST_ACTOR
    );
    const req = new Request(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer secret-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_status", arguments: {} },
      }),
    });
    const res = await handleMcpRequest(req, env);
    const json = (await res.json()) as any;
    const payload = JSON.parse(json.result.content[0].text);
    expect(Array.isArray(payload.runs)).toBe(true);
    expect(payload.itemsByStatus).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: "new", c: 1 })])
    );
  });

  it("returns checkAuth's plain 401 Response on auth failure (not a JSON-RPC error)", async () => {
    const env = makeEnv();
    const req = new Request(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer wrong",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list" }),
    });
    const res = await handleMcpRequest(req, env);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json).toEqual({ error: "unauthorized" });
  });
});
