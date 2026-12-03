/**
 * A5: POST /api/subscribe with someone else's address must not be able to
 * fill their inbox, whatever IP it comes from. Real SQLite and migrations;
 * only the EMAIL binding is stubbed.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureMailSchema, resetMailSchemaCache } from "../mail/schema.js";
import {
  isSubscribeError,
  parseSubscribeBody,
  subscribe,
} from "../subscribe/handlers.js";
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

  async batch(statements: { run: () => Promise<unknown> }[]) {
    for (const statement of statements) await statement.run();
    return [];
  }
}

const schedule = (job: Promise<unknown>) => void job;

const EMAIL = "reader@aidr-test.dev";

let sqlite: DatabaseSync;
let env: Env;
let sent: { to: string }[];

function post(email = EMAIL, ip: string | null = null, at = Date.now()) {
  vi.setSystemTime(at);
  return subscribe(env, parseSignup({ email: email, lang: "en" }), {
    ip: ip,
    schedule: schedule,
  });
}

function parseSignup(body: Record<string, unknown>) {
  const input = parseSubscribeBody(body);
  if (isSubscribeError(input)) throw new Error(input.error);
  return input;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(path.join(migrationsDir, name), "utf8"));
  }
  sent = [];
  env = {
    DB: new SqliteD1(sqlite) as unknown as D1Database,
    EMAIL: { send: async (msg: { to: string }) => void sent.push(msg) },
  } as unknown as Env;
  resetMailSchemaCache();
  await ensureMailSchema(env.DB);
});

afterEach(() => {
  vi.useRealTimers();
  sqlite.close();
});

describe("subscribe limits per address", () => {
  it("mails a pending address at most 3 times a day, even from rotating IPs", async () => {
    const start = Date.UTC(2026, 11, 4, 8);
    const answers = [];
    for (let i = 0; i < 5; i++) {
      answers.push(await post(EMAIL, `203.0.113.${i + 1}`, start + i * 60_000));
    }
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    await vi.waitFor(() => expect(sent).toHaveLength(3));
  });

  it("allows 3 mails a day, then none until the window moves", async () => {
    const start = Date.UTC(2026, 11, 4, 0);
    for (let hour = 0; hour < 6; hour++) {
      await post(EMAIL, null, start + hour * 3_700_000);
    }
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    await post(EMAIL, null, start + 25 * 3_600_000);
    await vi.waitFor(() => expect(sent).toHaveLength(4));
  });

  it("limits settings-change mail to a confirmed address the same way", async () => {
    sqlite
      .prepare(
        `INSERT INTO subscribers (email, lang, timezone, created_at, confirmed, unsubscribe_token, digest_size, mail_format)
         VALUES (?, 'vi', 'Asia/Ho_Chi_Minh', 0, 1, 'tok-confirmed', 5, 'design')`
      )
      .run(EMAIL);
    const start = Date.UTC(2026, 11, 4, 8);
    for (let i = 0; i < 5; i++) {
      await post(EMAIL, `203.0.113.${i + 1}`, start + i * 1000);
    }
    await vi.waitFor(() => expect(sent).toHaveLength(3));
  });

  it("does not let one address use up another's budget", async () => {
    const start = Date.UTC(2026, 11, 4, 8);
    await post(EMAIL, null, start);
    await post("other@aidr-test.dev", null, start + 1000);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
  });

  it("never rewrites a row that was confirmed after the first read", async () => {
    sqlite
      .prepare(
        `INSERT INTO subscribers (email, lang, timezone, created_at, confirmed, unsubscribe_token, digest_size, mail_format)
         VALUES (?, 'vi', 'Asia/Ho_Chi_Minh', 0, 1, 'tok-confirmed', 5, 'design')`
      )
      .run(EMAIL);
    // The upsert alone, as the race leaves it: the conflict must not touch a confirmed row.
    await env.DB.prepare(
      `INSERT INTO subscribers (email, lang, timezone, created_at, confirmed, unsubscribe_token)
       VALUES (?, 'en', 'UTC', 0, 0, 't')
       ON CONFLICT(email) DO UPDATE SET lang = excluded.lang
       WHERE subscribers.confirmed = 0`
    )
      .bind(EMAIL)
      .run();
    expect(
      sqlite.prepare("SELECT lang FROM subscribers WHERE email = ?").get(EMAIL)
    ).toEqual({ lang: "vi" });
  });
});
