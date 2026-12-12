import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  digestKey,
  dispatchStoryNotifications,
  NOTIFY_MAX_ATTEMPTS,
} from "../notify/index.js";
import type { Env } from "../types.js";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

type SqliteInput = null | number | bigint | string | NodeJS.ArrayBufferView;

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}

  prepare(sql: string) {
    const statement = this.db.prepare(sql);
    let args: SqliteInput[] = [];
    const prepared = {
      bind: (...next: unknown[]) => {
        args = next as SqliteInput[];
        return prepared;
      },
      all: async () => ({ results: statement.all(...args) as unknown[] }),
      first: async () => statement.get(...args) ?? null,
      run: async () => {
        const result = statement.run(...args);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    };
    return prepared;
  }
}

const NOW = new Date("2026-10-01T03:00:00Z");
const DATE = "2026-10-01";

let sqlite: DatabaseSync;
let env: Env;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(path.join(migrationsDir, name), "utf8"));
  }
  const bullets = JSON.stringify([{ text: "A story", item_ids: [] }]);
  sqlite
    .prepare(
      "INSERT INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at) VALUES (?, ?, ?, ?)"
    )
    .run(DATE, bullets, bullets, NOW.getTime());
  env = {
    DB: new SqliteD1(sqlite) as unknown as D1Database,
    TELEGRAM_BOT_TOKEN: "token",
    TELEGRAM_VI_CHAT_ID: "@vi",
    TELEGRAM_EN_CHAT_ID: "@en",
  } as Env;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sqlite.close();
});

function digestRows() {
  return sqlite
    .prepare(
      "SELECT channel, status, attempts FROM notifications WHERE item_id = ? ORDER BY channel"
    )
    .all(digestKey(DATE)) as Array<{
    channel: string;
    status: string;
    attempts: number;
  }>;
}

const refused = () =>
  vi.fn(async () => {
    throw new Error(
      "Too many subrequests by single Worker invocation. To configure this limit, refer to https://developers.cloudflare.com/workers/wrangler/configuration/#limits"
    );
  });

const telegramOk = () =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }), {
        headers: { "content-type": "application/json" },
      })
  );

describe("notify under an exhausted subrequest budget", () => {
  it("stops at the first refusal and keeps the digest for the next run", async () => {
    const fetchMock = refused();
    vi.stubGlobal("fetch", fetchMock);

    for (let run = 0; run <= NOTIFY_MAX_ATTEMPTS; run++) {
      const report = await dispatchStoryNotifications(env);
      expect(Object.values(report.sent).every((n) => n === 0)).toBe(true);
    }

    expect(fetchMock).toHaveBeenCalledTimes(NOTIFY_MAX_ATTEMPTS + 1);
    expect(digestRows()).toEqual([
      { channel: "telegram", status: "failed", attempts: 0 },
    ]);

    const ok = telegramOk();
    vi.stubGlobal("fetch", ok);
    const sent = await dispatchStoryNotifications(env);
    expect(sent.sent).toMatchObject({ telegram: 1, "telegram-en": 1 });
    expect(ok).toHaveBeenCalledTimes(2);
    expect(digestRows().map((r) => r.status)).toEqual(["sent", "sent"]);

    const replay = telegramOk();
    vi.stubGlobal("fetch", replay);
    await dispatchStoryNotifications(env);
    expect(replay).not.toHaveBeenCalled();
  });
});

describe("claim before send", () => {
  it("two concurrent dispatches post each digest exactly once", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await gate;
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 7 } }),
        { headers: { "content-type": "application/json" } }
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = dispatchStoryNotifications(env);
    const second = dispatchStoryNotifications(env);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    const reports = await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const total = reports
      .flatMap((r) => Object.values(r.sent))
      .reduce((a, b) => a + b, 0);
    expect(total).toBe(2);
    expect(digestRows().map((r) => r.status)).toEqual(["sent", "sent"]);
  });

  it("does not resend after a success whose step is retried", async () => {
    vi.stubGlobal("fetch", telegramOk());
    await dispatchStoryNotifications(env);
    const retry = telegramOk();
    vi.stubGlobal("fetch", retry);
    const report = await dispatchStoryNotifications(env);
    expect(retry).not.toHaveBeenCalled();
    expect(report.reasons.telegram?.digest).toBe("already_sent");
  });

  it("keeps a timed-out send final", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      })
    );
    await dispatchStoryNotifications(env);
    expect(digestRows().map((r) => r.status)).toEqual([
      "ambiguous",
      "ambiguous",
    ]);
    const next = telegramOk();
    vi.stubGlobal("fetch", next);
    const report = await dispatchStoryNotifications(env);
    expect(next).not.toHaveBeenCalled();
    expect(report.reasons.telegram?.digest).toBe("outcome_unknown");
  });

  it("never re-claims a claim whose outcome was not recorded", async () => {
    sqlite
      .prepare(
        "INSERT INTO notifications (channel, item_id, target, status, attempts, posted_at) VALUES ('telegram', ?, '@vi', 'sending', 0, 0)"
      )
      .run(digestKey(DATE));
    const fetchMock = telegramOk();
    vi.stubGlobal("fetch", fetchMock);
    const report = await dispatchStoryNotifications(env);
    expect(report.reasons.telegram?.digest).toBe("outcome_unknown");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
