import { describe, expect, it } from "vitest";
import type { DbReader } from "./db";
import { getDayArchive, getFeed } from "./feed-queries";

function tracingDb() {
  let inFlight = 0;
  let waves = 0;
  let trips = 0;
  const writes: string[] = [];
  const trip = <T>(sqls: string[], result: T): Promise<T> => {
    trips += 1;
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    for (const sql of sqls) {
      if (/^\s*(CREATE|UPDATE|INSERT|DELETE|ALTER)\b/i.test(sql)) {
        writes.push(sql.trim().split("\n")[0]);
      }
    }
    return new Promise((resolve) =>
      setTimeout(() => {
        inFlight -= 1;
        resolve(result);
      }, 0)
    );
  };
  const db = {
    prepare(sql: string) {
      const stmt = {
        sql,
        bind: () => stmt,
        all: () => trip([sql], { results: [] }),
        first: () => trip([sql], null),
        run: () => trip([sql], { success: true }),
      };
      return stmt;
    },
    batch: (stmts: { sql: string }[]) =>
      trip(
        stmts.map((s) => s.sql),
        stmts.map(() => ({ results: [] }))
      ),
  };
  return {
    db: db as unknown as DbReader,
    stats: () => ({ waves, trips, writes }),
  };
}

describe("homepage feed D1 round trips", () => {
  it("a cold isolate sends one batch, waits on one latency and writes nothing", async () => {
    const { db, stats } = tracingDb();
    await getFeed(db, { days: 3, readOrder: true, detail: false });
    expect(stats()).toEqual({ waves: 1, trips: 1, writes: [] });
  });

  it("the brief's cards ride in that batch", async () => {
    const { db, stats } = tracingDb();
    await getFeed(db, { days: 3, detail: false, briefCards: "en" });
    expect(stats()).toEqual({ waves: 1, trips: 1, writes: [] });
  });

  it("a warm isolate sends the same single batch", async () => {
    const { db, stats } = tracingDb();
    await getFeed(db, { days: 3, readOrder: true, detail: false });
    expect(stats()).toEqual({ waves: 1, trips: 1, writes: [] });
  });

  it("the full feed (sources included) still waits on one latency", async () => {
    const { db, stats } = tracingDb();
    await getFeed(db, { days: 3 });
    expect(stats()).toEqual({ waves: 1, trips: 1, writes: [] });
  });
});

describe("day archive D1 round trips", () => {
  it("reads stories, snapshot, neighbours and the day video in one batch", async () => {
    const { db, stats } = tracingDb();
    await getDayArchive(db, "2026-10-02");
    expect(stats()).toEqual({ waves: 1, trips: 1, writes: [] });
  });
});
