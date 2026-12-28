import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { loadAbResults } from "../../src/lib/ab-result.js";
import { decideAb } from "../ab.js";

const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

let raw: DatabaseSync;
let db: D1Database;
beforeEach(() => {
  raw = new DatabaseSync(":memory:");
  raw.exec(
    readFileSync(
      new URL("../../migrations/0119_ab_counts.sql", import.meta.url),
      "utf8"
    )
  );
  const prepare = (sql: string) => {
    const make = (args: any[]) => ({
      bind: (...next: any[]) => make(next),
      run: async () => raw.prepare(sql).run(...args),
      all: async () => ({ results: raw.prepare(sql).all(...args) }),
    });
    return make([]);
  };
  db = { prepare } as unknown as D1Database;
});

const send = (over: Partial<Parameters<typeof decideAb>[0]> = {}) =>
  decideAb({
    ua: BROWSER,
    fetchSite: "same-origin",
    client: "web",
    ip: "192.0.2.1",
    limiter: undefined,
    body: JSON.stringify({ test: "weekly", variant: "b", event: "seen" }),
    db,
    day: "2026-12-23",
    ...over,
  });

const weekly = async () =>
  (await loadAbResults(db as never)).find((r) => r.test === "weekly");

describe("POST /api/ab", () => {
  it("adds one per visitor and reads it back per version", async () => {
    await send();
    await send({ day: "2026-12-24" });
    await send({
      body: JSON.stringify({ test: "weekly", variant: "b", event: "goal" }),
    });
    expect(await weekly()).toMatchObject({
      since: "2026-12-23",
      a: { seen: 0, goal: 0 },
      b: { seen: 2, goal: 1 },
      verdict: "collecting",
    });
  });

  it("counts no bot, no script and no other site", async () => {
    await send({ ua: "Googlebot/2.1" });
    await send({ ua: null });
    await send({ fetchSite: null });
    await send({ fetchSite: "cross-site" });
    expect((await weekly())?.b.seen).toBe(0);
  });

  it("counts an iPhone test from the release app only, and no web test from it", async () => {
    const body = JSON.stringify({
      test: "ios_sentence",
      variant: "b",
      event: "seen",
    });
    const app = {
      ua: "AIDR-iOS/0.1.80 (build 900; iOS 26.0)",
      fetchSite: null,
    };
    await send({ ...app, client: "ios-app", body });
    await send({ ...app, client: "ios-dev", body });
    await send({ body });
    await send({ ...app, client: "ios-app" });
    const ios = (await loadAbResults(db as never)).find(
      (r) => r.test === "ios_sentence"
    );
    expect(ios?.b.seen).toBe(1);
    expect((await weekly())?.b.seen).toBe(0);
  });

  it("limits an address per test and event, whichever version it claims", async () => {
    const keys: string[] = [];
    const limiter = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: keys.length === 1 };
      },
    } as unknown as RateLimit;
    await send({ limiter });
    await send({
      limiter,
      body: JSON.stringify({ test: "weekly", variant: "a", event: "seen" }),
    });
    expect(new Set(keys).size).toBe(1);
    expect(await weekly()).toMatchObject({ a: { seen: 0 }, b: { seen: 1 } });
  });

  it.each([
    "nope",
    "null",
    '{"test":"toString","variant":"a","event":"seen"}',
    '{"test":"weekly","variant":"c","event":"seen"}',
    '{"test":"weekly","variant":"a","event":"open"}',
  ])("refuses %s", async (body) => {
    expect(await send({ body })).toBe(400);
  });
});
