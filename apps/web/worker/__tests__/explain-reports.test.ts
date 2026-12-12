import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  decideExplainReport,
  isExplainReportBody,
  MAX_EXPLAIN_REPORTS_PER_IP_PER_DAY,
  parseExplainReport,
} from "../explain-reports.js";

const ITEM = "a".repeat(64);
const NOW = Date.UTC(2026, 11, 12, 5);

/** Real SQLite with the real migration, behind the slice of D1 the code uses. */
function database() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT)");
  raw.exec(
    readFileSync(
      new URL("../../migrations/0092_explain_related.sql", import.meta.url),
      "utf8"
    )
  );
  raw.prepare("INSERT INTO items VALUES (?, 'published')").run(ITEM);
  const statement = (sql: string, args: never[] = []) => ({
    bind: (...next: never[]) => statement(sql, next),
    first: async () => raw.prepare(sql).get(...args) ?? null,
    run: async () => ({
      meta: { changes: Number(raw.prepare(sql).run(...args).changes) },
    }),
  });
  const db = { prepare: (sql: string) => statement(sql) } as never;
  const rows = () =>
    raw.prepare("SELECT * FROM explain_reports").all() as Record<
      string,
      unknown
    >[];
  return { db, rows };
}

const APP = new Headers({ "X-AIDR-Client": "ios/0.1.24+348" });

function body(over: Record<string, unknown> = {}) {
  return JSON.stringify({
    item_id: ITEM,
    kind: "explain",
    lang: "vi",
    explain_kind: "why",
    provenance: "on_device",
    ...over,
  });
}

describe("parseExplainReport", () => {
  it("takes ids and labels from fixed lists", () => {
    expect(parseExplainReport(body())).toEqual({
      itemId: ITEM,
      lang: "vi",
      kind: "why",
      provenance: "on_device",
    });
  });

  it.each([
    ["not JSON", "{"],
    ["an id that is not a story id", body({ item_id: "../x" })],
    ["a language that is not en or vi", body({ lang: "fr" })],
    ["an unknown explain_kind", body({ explain_kind: "story" })],
    ["an unknown provenance", body({ provenance: "server" })],
    ["a kind that is not explain", body({ kind: "image" })],
    [
      "answer text in the body (privacy rule C6)",
      body({ answer: "The model said ..." }),
    ],
    ["prompt text in the body", body({ prompt: "Explain this" })],
    ["a text key under an allowed name", body({ text: "x" })],
  ])("refuses %s", (_name, raw) => {
    expect(parseExplainReport(raw)).toBeNull();
  });

  it("is told apart from a media report by its kind", () => {
    expect(isExplainReportBody(body())).toBe(true);
    expect(isExplainReportBody(JSON.stringify({ kind: "image" }))).toBe(false);
    expect(isExplainReportBody("{")).toBe(false);
  });
});

describe("decideExplainReport", () => {
  const input = (db: never, over: Record<string, unknown> = {}) => ({
    headers: APP,
    ip: "198.51.100.7",
    body: body(),
    db,
    now: NOW,
    ...over,
  });

  it("stores one row per reader and answer: a second tap adds nothing", async () => {
    const { db, rows } = database();
    expect(await decideExplainReport(input(db))).toBe(204);
    expect(await decideExplainReport(input(db))).toBe(204);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      item_id: ITEM,
      lang: "vi",
      kind: "why",
      provenance: "on_device",
      app_version: "0.1.24+348",
    });
  });

  it("never stores the raw IP", async () => {
    const { db, rows } = database();
    await decideExplainReport(input(db));
    expect(JSON.stringify(rows())).not.toContain("198.51.100.7");
  });

  it("answers 400 for a body with answer text in it, and stores nothing", async () => {
    const { db, rows } = database();
    expect(
      await decideExplainReport(input(db, { body: body({ answer: "x" }) }))
    ).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  it("answers 404 for a story that is not published", async () => {
    const { db } = database();
    expect(
      await decideExplainReport(
        input(db, { body: body({ item_id: "b".repeat(64) }) })
      )
    ).toBe(404);
  });

  it("answers 413 over 1 KB", async () => {
    const { db } = database();
    expect(
      await decideExplainReport(
        input(db, { body: body({ pad: "x".repeat(2000) }) })
      )
    ).toBe(413);
  });

  it("ignores a request that is not the iOS app, or has no IP", async () => {
    const { db, rows } = database();
    expect(
      await decideExplainReport(input(db, { headers: new Headers() }))
    ).toBe(204);
    expect(await decideExplainReport(input(db, { ip: null }))).toBe(204);
    expect(rows()).toHaveLength(0);
  });

  it("caps one IP a day, so a script cannot flood the list", async () => {
    const { db, rows } = database();
    const lastKinds = ["simple", "why", "terms"] as const;
    let n = 0;
    for (const lang of ["en", "vi"] as const) {
      for (const k of lastKinds) {
        for (const provenance of ["prepared", "on_device"] as const) {
          n++;
          await decideExplainReport(
            input(db, { body: body({ lang, explain_kind: k, provenance }) })
          );
        }
      }
    }
    expect(rows()).toHaveLength(n);
    expect(n).toBeLessThan(MAX_EXPLAIN_REPORTS_PER_IP_PER_DAY);
  });

  it("answers 429 over the cap for a new answer, 204 for a repeat", async () => {
    const { db } = database();
    // Fill the cap with other stories so only the (lang, kind) varies below.
    const raw = db as unknown as {
      prepare: (s: string) => {
        bind: (...a: never[]) => { run: () => Promise<unknown> };
      };
    };
    for (let i = 0; i < MAX_EXPLAIN_REPORTS_PER_IP_PER_DAY; i++) {
      const id = i.toString(16).padStart(64, "0");
      await raw
        .prepare("INSERT INTO items VALUES (?, 'published')")
        .bind(id as never)
        .run();
      expect(
        await decideExplainReport(input(db, { body: body({ item_id: id }) }))
      ).toBe(204);
    }
    expect(
      await decideExplainReport(input(db, { body: body({ lang: "en" }) }))
    ).toBe(429);
    expect(
      await decideExplainReport(
        input(db, {
          body: body({ item_id: (0).toString(16).padStart(64, "0") }),
        })
      )
    ).toBe(204);
  });
});
