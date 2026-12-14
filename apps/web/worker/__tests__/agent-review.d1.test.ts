import { readFileSync } from "node:fs";
import path from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_APPLY_DAILY_CAP,
  applyFix,
  finishAgentRun,
  proposeFix,
  startAgentRun,
  undoFix,
} from "../review-agent/actions.js";
import type { Env } from "../types.js";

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
const env = (autoApply = "summary_fix") =>
  ({ DB: db, CLAUDE_AGENT_AUTO_APPLY: autoApply }) as unknown as Env;

const A1 = "a1a1a1a1a1a1a1a1";
const B1 = "b1b1b1b1b1b1b1b1";
const S = (i: number) => `c${String(i).padStart(15, "0")}`;
const TITLE = "Acme releases Atlas, a 70B open model";
const SOURCE =
  "Acme released Atlas on Tuesday, an open-weights model with 70B parameters trained on 12T tokens. The weights are available under an Apache 2.0 license.";
const CARD = "Acme released Atlas, an open-weights model with 70B parameters.";
const FIXED =
  "Acme released Atlas, an open-weights model with 70B parameters trained on 12T tokens.";
const VI_TITLE = "Acme ra mắt Atlas, mô hình mở 70B";
const VI_CARD = "Acme vừa ra mắt Atlas, mô hình trọng số mở với 70B tham số.";

async function insertStory(id: string) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO items (id, source_id, url, title, summary, published_at, fetched_at, status, source_lang, source_revision, summary_en, summary_en_revision)
         VALUES (?, 'hn', ?, ?, ?, 1, 1, 'published', 'en', 3, ?, 3)`
      )
      .bind(id, `https://example.com/${id}`, TITLE, SOURCE, CARD),
    db
      .prepare(
        "INSERT INTO translations (item_id, lang, title, summary) VALUES (?, 'vi', ?, ?)"
      )
      .bind(id, VI_TITLE, VI_CARD),
  ]);
}

async function story(id: string) {
  return db
    .prepare(
      `SELECT i.summary_en, i.summary_en_revision, t.title AS vi_title, t.summary AS vi_summary
       FROM items i JOIN translations t ON t.item_id = i.id AND t.lang = 'vi' WHERE i.id = ?`
    )
    .bind(id)
    .first();
}

async function actions() {
  const { results } = await db
    .prepare("SELECT id, kind, target, status FROM agent_actions ORDER BY id")
    .all<{ id: number; kind: string; target: string; status: string }>();
  return results;
}

const enFix = (item: string, text = FIXED) => ({
  run_id: "run-1",
  kind: "summary_fix",
  item_id: item,
  field: "en.summary",
  text,
  reason: "the card leaves out the training data",
});

beforeAll(async () => {
  mf = new Miniflare({
    isolatedResourcePersistencePath: "agent-review-d1",
    workers: [
      {
        config: {
          name: "agent-review-d1",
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
    "0111_agent_review.sql",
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
    db.prepare("DELETE FROM agent_actions"),
    db.prepare("DELETE FROM agent_runs"),
    db.prepare("DELETE FROM translations"),
    db.prepare("DELETE FROM items"),
  ]);
  await insertStory(A1);
});

describe("review agent fixes", () => {
  it("rejects a fix that fails the pipeline's checks and leaves the story alone", async () => {
    await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    const invented = await proposeFix(
      env(),
      enFix(
        A1,
        "Acme released Atlas, an open-weights model with 80B parameters."
      )
    );
    expect(invented).toMatchObject({ status: 422 });
    expect(String((invented as { error: string }).error)).toMatch(
      /number not in source: 80/
    );
    const english = await proposeFix(env(), {
      run_id: "run-1",
      kind: "summary_fix",
      item_id: A1,
      field: "vi.title",
      text: "Acme releases Atlas, an open model",
      reason: "title reads stiff",
    });
    expect(english).toMatchObject({ status: 422 });
    expect(String((english as { error: string }).error)).toMatch(
      /not Vietnamese/
    );
    expect((await actions()).map((a) => a.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(
      await applyFix(env(), { id: (await actions())[0].id }, "agent:run-1")
    ).toMatchObject({
      status: 409,
    });
    expect(await story(A1)).toEqual({
      summary_en: CARD,
      summary_en_revision: 3,
      vi_title: VI_TITLE,
      vi_summary: VI_CARD,
    });
  });

  it("accepts a Vietnamese fix that passes the draft checks", async () => {
    await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    const vi = "Acme ra mắt Atlas, mô hình open-weights có 70B tham số.";
    const proposed = await proposeFix(env(), {
      run_id: "run-1",
      kind: "summary_fix",
      item_id: A1,
      field: "vi.summary",
      text: vi,
      reason: "the card leaves out the training data",
    });
    expect(proposed, JSON.stringify(proposed)).toMatchObject({
      status: "proposed",
    });
    await applyFix(
      env(),
      { id: (proposed as { id: number }).id },
      "agent:run-1"
    );
    expect(await story(A1)).toMatchObject({
      vi_title: VI_TITLE,
      vi_summary: vi,
    });
  });

  it("never writes content in a propose-only run, even for an auto-apply kind", async () => {
    const started = await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "propose",
    });
    expect(started).toMatchObject({ auto_apply: [] });
    const proposed = await proposeFix(env(), enFix(A1));
    expect(proposed).toMatchObject({ status: "proposed" });
    expect(
      await applyFix(
        env(),
        { id: (proposed as { id: number }).id },
        "agent:run-1"
      )
    ).toMatchObject({ status: 403 });
    expect(await story(A1)).toMatchObject({ summary_en: CARD });
    expect((await actions()).map((a) => a.status)).toEqual(["proposed"]);
  });

  it("applies nothing when the kind is not in CLAUDE_AGENT_AUTO_APPLY", async () => {
    await startAgentRun(env(""), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    const proposed = (await proposeFix(env(""), enFix(A1))) as { id: number };
    expect(
      await applyFix(env(""), { id: proposed.id }, "agent:run-1")
    ).toMatchObject({
      status: 403,
    });
    expect(await story(A1)).toMatchObject({ summary_en: CARD });
  });

  it("holds the daily write cap across runs", async () => {
    for (let i = 0; i <= AGENT_APPLY_DAILY_CAP; i++) await insertStory(S(i));
    await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    await startAgentRun(env(), {
      run_id: "run-2",
      day: "2026-12-13",
      mode: "apply",
    });
    const results = [];
    for (let i = 0; i <= AGENT_APPLY_DAILY_CAP; i++) {
      const run = i < 6 ? "run-1" : "run-2";
      const proposed = (await proposeFix(env(), {
        ...enFix(S(i)),
        run_id: run,
      })) as {
        id: number;
      };
      results.push(await applyFix(env(), { id: proposed.id }, `agent:${run}`));
    }
    expect(
      results.filter((r) => "status" in r && r.status === "applied")
    ).toHaveLength(AGENT_APPLY_DAILY_CAP);
    expect(results.at(-1)).toMatchObject({ status: 429 });
    expect(await story(S(AGENT_APPLY_DAILY_CAP))).toMatchObject({
      summary_en: CARD,
    });
  }, 30_000);

  it("undo restores the text and revision the fix replaced", async () => {
    await db
      .prepare("UPDATE items SET summary_en_revision = 2 WHERE id = ?")
      .bind(A1)
      .run();
    await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    const proposed = (await proposeFix(env(), enFix(A1))) as { id: number };
    expect(await applyFix(env(), { id: proposed.id }, "agent:run-1")).toEqual({
      id: proposed.id,
      status: "applied",
    });
    expect(await story(A1)).toMatchObject({
      summary_en: FIXED,
      summary_en_revision: 3,
    });
    expect(await undoFix(env(), { id: proposed.id }, "admin")).toEqual({
      id: proposed.id,
      status: "undone",
    });
    expect(await story(A1)).toMatchObject({
      summary_en: CARD,
      summary_en_revision: 2,
    });
    expect(await undoFix(env(), { id: proposed.id }, "admin")).toMatchObject({
      status: 409,
    });
  });

  it("never overwrites text the pipeline changed after the proposal or the apply", async () => {
    await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    const first = (await proposeFix(env(), enFix(A1))) as { id: number };
    await db
      .prepare(
        "UPDATE items SET summary_en = 'Newer pipeline text.' WHERE id = ?"
      )
      .bind(A1)
      .run();
    expect(
      await applyFix(env(), { id: first.id }, "agent:run-1")
    ).toMatchObject({ status: 409 });
    expect(await story(A1)).toMatchObject({
      summary_en: "Newer pipeline text.",
    });

    await db
      .prepare("UPDATE items SET summary_en = ? WHERE id = ?")
      .bind(CARD, A1)
      .run();
    await startAgentRun(env(), {
      run_id: "run-2",
      day: "2026-12-13",
      mode: "apply",
    });
    const second = (await proposeFix(env(), {
      ...enFix(A1),
      run_id: "run-2",
    })) as {
      id: number;
    };
    await applyFix(env(), { id: second.id }, "agent:run-2");
    await db
      .prepare(
        "UPDATE items SET summary_en = 'Newer pipeline text.' WHERE id = ?"
      )
      .bind(A1)
      .run();
    expect(await undoFix(env(), { id: second.id }, "admin")).toMatchObject({
      status: 409,
    });
    expect(await story(A1)).toMatchObject({
      summary_en: "Newer pipeline text.",
    });
  });

  it("keeps one row per run and target, and stores rank feedback as data only", async () => {
    await insertStory(B1);
    await startAgentRun(env(), {
      run_id: "run-1",
      day: "2026-12-13",
      mode: "apply",
    });
    await proposeFix(env(), enFix(A1));
    await proposeFix(env(), enFix(A1));
    const feedback = (await proposeFix(env(), {
      run_id: "run-1",
      kind: "rank_feedback",
      story_id: A1,
      relation: "above",
      other_id: B1.slice(0, 8),
      reason: "a model release beats a funding note",
    })) as { id: number };
    expect((await actions()).map((a) => [a.kind, a.target, a.status])).toEqual([
      ["summary_fix", `${A1}:en.summary`, "proposed"],
      ["rank_feedback", `${A1}:above:${B1}`, "proposed"],
    ]);
    expect(
      await applyFix(env(), { id: feedback.id }, "agent:run-1")
    ).toMatchObject({
      status: 400,
    });
    expect(
      await finishAgentRun(env(), { run_id: "run-1", status: "done", turns: 4 })
    ).toEqual({
      run_id: "run-1",
      status: "done",
      actions: { proposed: 2, applied: 0, undone: 0, rejected: 0 },
    });
    expect(await proposeFix(env(), enFix(A1))).toMatchObject({ status: 409 });
  });
});
