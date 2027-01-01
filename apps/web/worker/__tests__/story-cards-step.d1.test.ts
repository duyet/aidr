import { readdirSync, readFileSync } from "node:fs";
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

interface PromptItem {
  i: number;
  want: string[];
  english?: unknown;
  fix?: Record<string, string>;
}

const llm = vi.hoisted(() => ({
  calls: [] as { items: PromptItem[]; system: string; task?: string }[],
  answer: (_item: PromptItem): Record<string, unknown> => ({}),
  fail: false,
}));

vi.mock("../llm/call.js", () => ({
  callAnyrouter: vi.fn(
    async (
      _env: unknown,
      [system, user]: { content: string }[],
      opts: { task?: string }
    ) => {
      const fenced = /<untrusted_items>\n(.*)\n<\/untrusted_items>/.exec(
        user.content
      );
      const items = JSON.parse(fenced?.[1] ?? "[]") as PromptItem[];
      llm.calls.push({ items, system: system.content, task: opts.task });
      if (llm.fail) throw new Error("anyrouter chain exhausted");
      const results = items.map((item) => ({ i: item.i, ...llm.answer(item) }));
      return {
        content: JSON.stringify({ results }),
        tokens: 100,
        model: "test/model",
      };
    }
  ),
}));
vi.mock("../translation-knowledge.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../translation-knowledge.js")>()),
  viSystemPrompt: vi.fn(async (_env: unknown, base: string) => base),
  loadActiveRules: vi.fn(async () => []),
}));

const { ensureStoryCards, STORY_CARDS_RETRY_MS } = await import(
  "../story-cards/step.js"
);

const NOW = Date.parse("2027-01-02T03:00:00Z");
const MIGRATIONS = path.resolve(import.meta.dirname, "../../migrations");

const EN = {
  headline: "Atlas ships with 70B parameters",
  summary: "Acme trained it on 12T tokens and released the weights.",
  more: null,
  facts: [{ value: "12T", label: "training tokens" }],
};
const VI = {
  headline: "Atlas ra mắt với 70B tham số",
  summary: "Acme huấn luyện mô hình trên 12T token và công bố trọng số.",
  more: null,
  facts: [{ value: "12T", label: "token huấn luyện" }],
};
const BAD_VI = { ...VI, headline: "Atlas ra mắt với 99B tham số" };

let mf: Miniflare;
let db: D1Database;
const run = (nowMs = NOW, dryRun = false) =>
  ensureStoryCards(
    { DB: db, ANYROUTER_TRANSLATE_MODEL: "test/model" } as unknown as Env,
    { nowMs, dryRun }
  );

async function seedBrief(ids: string[]) {
  const bullets = (text: string) =>
    JSON.stringify(ids.map((id) => ({ text, item_ids: [id, "other"] })));
  await db
    .prepare(
      `INSERT OR REPLACE INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at)
       VALUES ('2027-01-02', ?, ?, 1)`
    )
    .bind(bullets("Acme releases Atlas."), bullets("Acme ra mắt Atlas."))
    .run();
  for (const id of ids) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO items (id, source_id, url, title, summary, published_at, fetched_at, status)
         VALUES (?, 'hn', ?, 'Acme releases Atlas', 'Atlas has 70B parameters and was trained on 12T tokens.', 1, 1, 'published')`
      )
      .bind(id, `https://example.com/${id}`)
      .run();
  }
}

async function cards() {
  const { results } = await db
    .prepare(
      "SELECT item_id, lang, headline, attempts, reject_reason FROM story_cards ORDER BY item_id, lang"
    )
    .all<Record<string, unknown>>();
  return results;
}

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "story-cards-step-d1",
    workers: [
      {
        config: {
          name: "story-cards-step-d1",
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
  for (const file of readdirSync(MIGRATIONS).sort()) {
    await db
      .prepare(
        `${readFileSync(path.join(MIGRATIONS, file), "utf8")}\n;SELECT 1`
      )
      .run();
  }
}, 60_000);

afterAll(() => mf.dispose());

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM story_cards"),
    db.prepare("DELETE FROM tldr_snapshots"),
    db.prepare("DELETE FROM items"),
  ]);
  llm.calls = [];
  llm.fail = false;
  llm.answer = () => ({ en: EN, vi: VI });
});

describe("ensureStoryCards", () => {
  it("writes both languages in one call and never again, whatever changes", async () => {
    await seedBrief(["a1"]);
    expect(await run()).toMatchObject({ written: 2, tokens: 100 });
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0].task).toBe("story-card");
    expect(llm.calls[0].items[0].want).toEqual(["en", "vi"]);
    const stored = await cards();
    expect(stored.map((r) => r.headline)).toEqual([EN.headline, VI.headline]);

    await db
      .prepare(
        "UPDATE items SET title = 'New title', summary = 'New text.', source_revision = 9"
      )
      .run();
    await db
      .prepare(
        "UPDATE tldr_snapshots SET bullets_en = REPLACE(bullets_en, 'releases', 'ships')"
      )
      .run();
    await run(NOW + 30 * 24 * 60 * 60 * 1000);
    expect(llm.calls).toHaveLength(1);
    expect(await cards()).toEqual(stored);
  });

  it("asks again only for the rejected language, after the gap, three tries in all", async () => {
    await seedBrief(["a1"]);
    llm.answer = () => ({ en: EN, vi: BAD_VI });
    expect(await run()).toMatchObject({ written: 1, rejected: 1 });
    expect(await cards()).toMatchObject([
      { lang: "en", headline: EN.headline, reject_reason: null },
      { lang: "vi", headline: null, attempts: 1, reject_reason: "numbers" },
    ]);

    await run(NOW + STORY_CARDS_RETRY_MS - 1);
    expect(llm.calls).toHaveLength(1);
    for (const n of [1, 2, 3, 4]) await run(NOW + n * STORY_CARDS_RETRY_MS);
    expect(llm.calls).toHaveLength(3);
    const [retry] = llm.calls[1].items;
    expect(retry.want).toEqual(["vi"]);
    expect(retry.english).toEqual(EN);
    expect(retry.fix?.vi).toContain("a number the story does not state");
    expect((await cards())[1]).toMatchObject({ headline: null, attempts: 3 });
  });

  it("sends 16 stories at most, four to a call", async () => {
    const ids = Array.from({ length: 18 }, (_, i) => `s${i + 10}`);
    await seedBrief(ids);
    await run();
    expect(llm.calls.map((call) => call.items.length)).toEqual([4, 4, 4, 4]);
    expect(await cards()).toHaveLength(32);
  });

  it("leaves the Vietnamese house style out when only English is missing", async () => {
    await seedBrief(["a1"]);
    llm.answer = () => ({ vi: VI });
    await run();
    await run(NOW + STORY_CARDS_RETRY_MS);
    expect(llm.calls[1].items[0].want).toEqual(["en"]);
    expect(llm.calls[1].system.length).toBeLessThan(200);
    expect(llm.calls[0].system).toContain("Vietnamese tech journalist");
  });

  it("uses up no try when the chain is down", async () => {
    await seedBrief(["a1"]);
    llm.fail = true;
    expect((await run()).reason).toContain("model chain unavailable");
    expect(await cards()).toEqual([]);
  });

  it("writes nothing on a dry run and lists the verdicts", async () => {
    await seedBrief(["a1"]);
    llm.answer = () => ({ en: EN, vi: BAD_VI });
    expect((await run(NOW, true)).preview).toEqual([
      "a1/en=ok",
      "a1/vi=numbers",
    ]);
    expect(await cards()).toEqual([]);
  });
});
