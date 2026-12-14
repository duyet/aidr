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

const llm = vi.hoisted(() => ({
  en: "{}",
  vi: "{}",
  calls: [] as { lang: "en" | "vi"; user: string }[],
  fail: false,
}));

vi.mock("../llm/call.js", () => ({
  callAnyrouter: vi.fn(
    async (
      _env: unknown,
      messages: { role: string; content: string }[],
      opts: { accept?: (raw: string) => boolean }
    ) => {
      const user = messages.find((m) => m.role === "user")?.content ?? "";
      const lang = user.includes("Write the Vietnamese") ? "vi" : "en";
      llm.calls.push({ lang, user });
      if (llm.fail) throw new Error("anyrouter chain exhausted");
      const content = llm[lang];
      if (opts.accept && !opts.accept(content)) throw new Error("bad_output");
      return { content, tokens: 100, model: "test/model" };
    }
  ),
}));
vi.mock("../translation-knowledge.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../translation-knowledge.js")>()),
  viSystemPrompt: vi.fn(async (_env: unknown, base: string) => base),
  loadActiveRules: vi.fn(async () => []),
}));

const { ensureSummaryLengths, SUMMARY_LENGTHS_RETRY_MS } = await import(
  "../summary-lengths/step.js"
);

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
  ({ DB: db, ANYROUTER_TRANSLATE_MODEL: "test/model" }) as unknown as Env;

const NOW = Date.parse("2026-12-12T03:00:00Z");
const NOW_SEC = NOW / 1000;

const TITLE = "Acme releases Atlas, a 70B open model";
const SOURCE =
  "Acme released Atlas on Tuesday, an open-weights model with 70B parameters trained on 12T tokens. It uses a mixture-of-experts design with 16 experts. The weights are available under an Apache 2.0 license on Hugging Face.";
const SHORT =
  "Acme released Atlas, an open-weights model with 70B parameters. It uses a mixture-of-experts design.";
const VI_TITLE = "Acme ra mắt Atlas, mô hình mở 70B";
const VI_SHORT =
  "Acme vừa ra mắt Atlas, mô hình trọng số mở với 70B tham số. Mô hình dùng kiến trúc mixture-of-experts.";

const EN_VERY_SHORT =
  "Atlas was trained on 12T tokens and ships under Apache 2.0.";
const EN_MEDIUM =
  "Atlas was trained on 12T tokens and uses a mixture-of-experts design with 16 experts. The weights ship under an Apache 2.0 license on Hugging Face, so teams can run it themselves.";
const VI_VERY_SHORT =
  "Atlas được huấn luyện trên 12T token, phát hành theo Apache 2.0.";
const VI_MEDIUM =
  "Atlas được huấn luyện trên 12T token và dùng kiến trúc mixture-of-experts với 16 chuyên gia. Trọng số phát hành theo giấy phép Apache 2.0 trên Hugging Face, nên các nhóm có thể tự chạy.";

const answer = (very_short: string | null, medium: string | null) =>
  JSON.stringify({
    results: [
      {
        i: 0,
        ...(very_short ? { very_short } : {}),
        ...(medium ? { medium } : {}),
      },
    ],
  });

async function insertStory(id: string, opts: { vi?: boolean } = {}) {
  await db
    .prepare(
      `INSERT INTO items (id, source_id, url, title, summary, published_at, fetched_at, status, source_lang, summary_en, summary_en_revision)
       VALUES (?, 'hn', ?, ?, ?, ?, 1, 'published', 'en', ?, 0)`
    )
    .bind(id, `https://example.com/${id}`, TITLE, SOURCE, NOW_SEC - 600, SHORT)
    .run();
  if (opts.vi ?? true) {
    await db
      .prepare(
        "INSERT INTO translations (item_id, lang, title, summary) VALUES (?, 'vi', ?, ?)"
      )
      .bind(id, VI_TITLE, VI_SHORT)
      .run();
  }
}

async function rows() {
  const { results } = await db
    .prepare(
      "SELECT item_id, lang, length, body, attempts, reject_reason, created_at FROM story_summaries ORDER BY item_id, lang, length"
    )
    .all<Record<string, unknown>>();
  return results;
}

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "summary-lengths-step-d1",
    workers: [
      {
        config: {
          name: "summary-lengths-step-d1",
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
  for (const name of [
    "0001_init.sql",
    "0055_items_summary_en.sql",
    "0087_media_reports.sql",
    "0092_explain_related.sql",
    "0093_story_summaries.sql",
    "0094_reader_reports.sql",
  ])
    for (const sql of statements(readFileSync(path.join(dir, name), "utf8")))
      await db.prepare(sql).run();
  await db
    .prepare(
      "ALTER TABLE items ADD COLUMN source_lang TEXT NOT NULL DEFAULT 'en'"
    )
    .run();
  await db
    .prepare(
      "ALTER TABLE items ADD COLUMN source_revision INTEGER NOT NULL DEFAULT 0"
    )
    .run();
});

afterAll(async () => {
  await mf.dispose();
});

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM story_summaries"),
    db.prepare("DELETE FROM reader_reports"),
    db.prepare("DELETE FROM translations"),
    db.prepare("DELETE FROM items"),
  ]);
  llm.calls = [];
  llm.fail = false;
  llm.en = answer(EN_VERY_SHORT, EN_MEDIUM);
  llm.vi = answer(VI_VERY_SHORT, VI_MEDIUM);
});

describe("ensureSummaryLengths", () => {
  it("writes both lengths in both languages with one call each, and a replay makes none", async () => {
    await insertStory("a1");
    const first = await ensureSummaryLengths(env(), { nowMs: NOW });
    expect(first.written).toBe(4);
    expect(llm.calls.map((c) => c.lang)).toEqual(["en", "vi"]);
    const stored = await rows();
    expect(stored.map((r) => [r.lang, r.length, r.body !== null])).toEqual([
      ["en", "medium", true],
      ["en", "very_short", true],
      ["vi", "medium", true],
      ["vi", "very_short", true],
    ]);

    llm.calls = [];
    const again = await ensureSummaryLengths(env(), { nowMs: NOW + 1000 });
    expect(again.reason).toBe("nothing to write");
    expect(llm.calls).toEqual([]);
    expect(await rows()).toEqual(stored);
  });

  it("rewrites a reported version once with the reports as fix, and marks the reports acted", async () => {
    await insertStory("a1", { vi: false });
    await ensureSummaryLengths(env(), { nowMs: NOW });
    const key = "a1:en:medium";
    llm.calls = [];
    llm.en = answer(
      null,
      EN_MEDIUM.replace(
        "so teams can run it themselves",
        "so teams can self-host it"
      )
    );
    for (const reporter of ["r1", "r2"]) {
      await db
        .prepare(
          "INSERT INTO reader_reports (item_id, lang, target, reason, length, client, reporter, created_at) VALUES ('a1', 'en', 'summary', 'unclear', 'medium', 'web', ?, ?)"
        )
        .bind(reporter, NOW)
        .run();
    }
    const stats = await ensureSummaryLengths(env(), {
      nowMs: NOW + 1000,
      forced: new Map([[key, ["readers found the text unclear"]]]),
    });
    expect(stats.written).toBe(1);
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0].user).toContain("readers found the text unclear");
    const row = await db
      .prepare(
        "SELECT body, repaired_at FROM story_summaries WHERE lang = 'en' AND length = 'medium'"
      )
      .first<{ body: string; repaired_at: number }>();
    expect(row?.body).toContain("self-host");
    expect(row?.repaired_at).toBe(NOW + 1000);
    const { results } = await db
      .prepare("SELECT status FROM reader_reports")
      .all<{ status: string }>();
    expect(results.map((r) => r.status)).toEqual(["acted", "acted"]);

    // the replay makes no call: a rewritten version is not forced again
    llm.calls = [];
    await ensureSummaryLengths(env(), { nowMs: NOW + 2000 });
    expect(llm.calls).toEqual([]);
  });

  it("makes no Vietnamese call for a story with no Vietnamese summary", async () => {
    await insertStory("a1", { vi: false });
    await ensureSummaryLengths(env(), { nowMs: NOW });
    expect(llm.calls.map((c) => c.lang)).toEqual(["en"]);
    expect((await rows()).every((r) => r.lang === "en")).toBe(true);
  });

  it("rejects only the length with a number the source does not state", async () => {
    await insertStory("a1");
    llm.en = answer(
      EN_VERY_SHORT,
      EN_MEDIUM.replace("16 experts", "99 experts")
    );
    const stats = await ensureSummaryLengths(env(), { nowMs: NOW });
    const en = (await rows()).filter((r) => r.lang === "en");
    expect(en.find((r) => r.length === "very_short")?.body).toBe(EN_VERY_SHORT);
    const medium = en.find((r) => r.length === "medium");
    expect(medium?.body).toBeNull();
    expect(medium?.reject_reason).toBe("numbers");
    expect(stats.rejected).toBe(1);
    const viMedium = (await rows()).find(
      (r) => r.lang === "vi" && r.length === "medium"
    );
    expect(viMedium).toBeUndefined();
  });

  it("retries a rejected length after 6 hours with the reason, at most 3 tries", async () => {
    await insertStory("a1", { vi: false });
    llm.en = answer(EN_VERY_SHORT, "Too short.");
    await ensureSummaryLengths(env(), { nowMs: NOW });
    expect(llm.calls).toHaveLength(1);

    await ensureSummaryLengths(env(), {
      nowMs: NOW + SUMMARY_LENGTHS_RETRY_MS - 1,
    });
    expect(llm.calls).toHaveLength(1);

    for (const n of [1, 2]) {
      await ensureSummaryLengths(env(), {
        nowMs: NOW + n * SUMMARY_LENGTHS_RETRY_MS,
      });
    }
    expect(llm.calls).toHaveLength(3);
    expect(llm.calls[1].user).toContain("fix");
    expect(llm.calls[1].user).toContain("too close to the card summary");
    expect(llm.calls[1].user).toContain('"want":["medium"]');

    await ensureSummaryLengths(env(), {
      nowMs: NOW + 3 * SUMMARY_LENGTHS_RETRY_MS,
    });
    expect(llm.calls).toHaveLength(3);
    const medium = (await rows()).find((r) => r.length === "medium");
    expect(medium?.attempts).toBe(3);
  });

  it("writes again when the card summary changes", async () => {
    await insertStory("a1", { vi: false });
    await ensureSummaryLengths(env(), { nowMs: NOW });
    await db
      .prepare("UPDATE items SET summary_en = ? WHERE id = 'a1'")
      .bind(`${SHORT} Weights are on Hugging Face.`)
      .run();
    llm.calls = [];
    await ensureSummaryLengths(env(), { nowMs: NOW + 1000 });
    expect(llm.calls).toHaveLength(1);
    expect((await rows()).every((r) => r.attempts === 1)).toBe(true);
  });

  it("a dry run lists the verdicts and writes nothing", async () => {
    await insertStory("a1");
    const stats = await ensureSummaryLengths(env(), {
      dryRun: true,
      nowMs: NOW,
    });
    expect(
      stats.preview?.map((p) => `${p.lang}/${p.length}=${p.verdict}`)
    ).toEqual([
      "en/very_short=ok",
      "en/medium=ok",
      "vi/very_short=ok",
      "vi/medium=ok",
    ]);
    expect(await rows()).toEqual([]);
  });

  it("writes nothing and spends no attempt when the model chain is down", async () => {
    await insertStory("a1");
    llm.fail = true;
    const stats = await ensureSummaryLengths(env(), { nowMs: NOW });
    expect(stats.reason).toContain("model chain unavailable");
    expect(await rows()).toEqual([]);
  });
});
