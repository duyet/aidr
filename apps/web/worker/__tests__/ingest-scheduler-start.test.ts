import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    ctx: unknown;
    env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

import { NewsIngestScheduler } from "../ingest-scheduler.js";
import type { D1Runner } from "../workflow-run.js";

/** One-table fake: INSERT upserts the row, UPDATE sets `error`, the
 * open-run SELECT returns the latest row. */
function fakeRunsDb() {
  let row: Record<string, unknown> | null = null;
  const db: D1Runner = {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => ({
        run: async () => {
          if (sql.startsWith("INSERT")) {
            row = {
              id: args[0],
              started_at: args[1],
              finished_at: args[2],
              error: args[5],
            };
          } else if (sql.startsWith("UPDATE") && row) {
            row.error = args[0];
          }
          return { success: true, meta: { changes: 1 } };
        },
        first: async <T>() => row as T,
      }),
    }),
  };
  return { db, row: () => row };
}

function memoryStorage(initialAlarm: number | null = null) {
  const data = new Map<string, unknown>();
  let alarm = initialAlarm;
  return {
    data,
    get: vi.fn(async (key: string) => data.get(key)),
    put: vi.fn(async (key: string, value: unknown) => {
      data.set(key, value);
    }),
    delete: vi.fn(async (key: string) => data.delete(key)),
    getAlarm: vi.fn(async () => alarm),
    setAlarm: vi.fn(async (at: number) => {
      alarm = at;
    }),
    deleteAlarm: vi.fn(async () => {
      alarm = null;
    }),
    alarm: () => alarm,
  };
}

describe("NewsIngestScheduler gate", () => {
  it("claims the window in canStart so a second trigger is skipped before markStarted", async () => {
    const { db } = fakeRunsDb();
    const storage = memoryStorage();
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create: vi.fn() } } as never
    );

    const first = await scheduler.canStart();
    const second = await scheduler.canStart();

    expect(first.skipped).toBe(false);
    expect(second).toMatchObject({ skipped: true, reason: "ran recently" });
  });

  it("lets force through the claimed window", async () => {
    const { db } = fakeRunsDb();
    const storage = memoryStorage();
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create: vi.fn() } } as never
    );
    await scheduler.canStart();
    await expect(scheduler.canStart({ force: true })).resolves.toMatchObject({
      skipped: false,
    });
  });

  // The GitHub watchdog posts every 15 minutes. If a skipped tick moved the
  // alarm, the alarm (and the GA4 and Facebook syncs on it) would never fire.
  it("leaves the alarm alone on a skipped tick", async () => {
    const { db } = fakeRunsDb();
    const storage = memoryStorage();
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create: vi.fn() } } as never
    );
    await scheduler.canStart();
    const armed = storage.alarm();
    storage.setAlarm.mockClear();

    await scheduler.canStart();

    expect(storage.setAlarm).not.toHaveBeenCalled();
    expect(storage.alarm()).toBe(armed);
  });

  it("arms a missing alarm on a skipped tick", async () => {
    const { db } = fakeRunsDb();
    const storage = memoryStorage();
    storage.data.set("last_started_at", Date.now());
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create: vi.fn() } } as never
    );

    await scheduler.canStart();

    expect(storage.alarm()).not.toBeNull();
  });

  it("does not claim the window for a dry or partial run", async () => {
    const { db } = fakeRunsDb();
    const storage = memoryStorage();
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create: vi.fn() } } as never
    );

    await scheduler.canStart({ scheduled: false });

    expect(storage.data.has("last_started_at")).toBe(false);
  });
});

describe("NewsIngestScheduler.startInstance", () => {
  // A failed create() must give the window back, or one transient error
  // blocks ingest for 25 minutes.
  it("releases the claimed window when create() fails", async () => {
    const { db } = fakeRunsDb();
    const create = vi.fn().mockRejectedValue(new Error("create down"));
    const storage = memoryStorage();
    storage.data.set("last_started_at", 1);
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create } } as never
    );

    await scheduler.tick();

    expect(storage.data.get("last_started_at")).toBe(1);
  });

  it("holds the gate while a created run is live", async () => {
    const { db } = fakeRunsDb();
    const create = vi.fn().mockResolvedValue({});
    const storage = memoryStorage();
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      { DB: db, NEWS_INGEST: { create } } as never
    );

    await scheduler.tick();
    const next = await scheduler.tick();

    expect(next).toMatchObject({ skipped: true });
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("NewsIngestScheduler with INGEST_SCHEDULER_PAUSED", () => {
  function pausedScheduler(flag: string | undefined) {
    const { db } = fakeRunsDb();
    const create = vi.fn().mockResolvedValue({});
    const storage = {
      get: vi.fn().mockResolvedValue(undefined),
      getAlarm: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      setAlarm: vi.fn().mockResolvedValue(undefined),
      deleteAlarm: vi.fn().mockResolvedValue(undefined),
    };
    const scheduler = new NewsIngestScheduler(
      { storage } as never,
      {
        DB: db,
        NEWS_INGEST: { create },
        INGEST_SCHEDULER_PAUSED: flag,
      } as never
    );
    return { scheduler, create, storage };
  }

  // A paused old account must not publish a second edition next to the
  // new one, so neither its own alarm nor a forced trigger may start a run.
  it("starts nothing and drops the alarm, even when forced", async () => {
    const { scheduler, create, storage } = pausedScheduler("true");

    await scheduler.alarm();
    const forced = await scheduler.tick({ force: true });
    const gate = await scheduler.canStart({ force: true });
    await scheduler.ensureArmed();

    expect(forced).toMatchObject({ skipped: true, reason: "scheduler paused" });
    expect(gate).toMatchObject({ skipped: true, reason: "scheduler paused" });
    expect(create).not.toHaveBeenCalled();
    expect(storage.setAlarm).not.toHaveBeenCalled();
    expect(storage.deleteAlarm).toHaveBeenCalled();
  });

  it("runs as before when the flag is unset or off", async () => {
    for (const flag of [undefined, "", "false"]) {
      const { scheduler, create, storage } = pausedScheduler(flag);
      await expect(scheduler.tick()).resolves.toMatchObject({ skipped: false });
      expect(create).toHaveBeenCalledTimes(1);
      expect(storage.setAlarm).toHaveBeenCalled();
      expect(storage.deleteAlarm).not.toHaveBeenCalled();
    }
  });
});
