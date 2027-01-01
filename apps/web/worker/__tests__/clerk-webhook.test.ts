import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLERK_USER_UPSERT_SQL } from "../clerk-users.js";
import {
  CLERK_USER_ID_PATTERN,
  CLERK_WEBHOOK_MAX_BODY_BYTES,
  CLERK_WEBHOOK_PATH,
  CLERK_WEBHOOK_TOLERANCE_SECONDS,
  clerkEventType,
  decodeClerkWebhookSecret,
  handleClerkWebhook,
  parseClerkUserEvent,
  verifyClerkWebhookSignature,
} from "../clerk-webhook.js";

function fixtureSecret(material: string): string {
  return ["wh", "sec", "_"].join("") + Buffer.from(material).toString("base64");
}

const SECRET = fixtureSecret("0".repeat(32));
const TOO_SHORT_SECRET = fixtureSecret("too-short");
const NOW_SEC = 1_800_000_000;
const NOW_MS = NOW_SEC * 1000;

function svixSignatureHeader(
  secret: string,
  id: string,
  timestamp: string,
  body: string
): string {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const mac = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest("base64");
  return `v1,${mac}`;
}

interface Recorded {
  sql: string;
  args: unknown[];
}

function fakeDb(options: { failOn?: Error } = {}) {
  const statements: Recorded[] = [];
  const db = {
    statements,
    prepare(sql: string) {
      const record: Recorded = { sql, args: [] };
      const statement = {
        bind: (...args: unknown[]) => {
          record.args = args;
          return statement;
        },
        run: async () => {
          if (options.failOn) throw options.failOn;
          statements.push(record);
          return { success: true };
        },
        first: async () => null,
        all: async () => ({ results: [] }),
      };
      return statement;
    },
    async batch(prepared: Array<{ run: () => Promise<unknown> }>) {
      const results: unknown[] = [];
      for (const statement of prepared) results.push(await statement.run());
      return results;
    },
  };
  return { db: db as unknown as D1Database, statements };
}

function userEvent(type: string, over: Record<string, unknown> = {}) {
  return {
    data: {
      id: "user_2abc",
      email_addresses: [{ id: "e1", email_address: "duyet@example.com" }],
      primary_email_address_id: "e1",
      created_at: 1_700_000_000_000,
      updated_at: 1_700_000_500_000,
      ...over,
    },
    object: "user",
    type,
  };
}

function verifiedUser(type: string, email: string) {
  return userEvent(type, {
    email_addresses: [
      {
        id: "e1",
        email_address: email,
        verification: { status: "verified" },
      },
    ],
    primary_email_address_id: "e1",
  });
}

type SqliteInput = null | number | bigint | string | NodeJS.ArrayBufferView;

function toSqliteInput(value: unknown): SqliteInput {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    ArrayBuffer.isView(value)
  ) {
    return value as SqliteInput;
  }
  throw new TypeError("Unsupported SQLite bind value");
}

class SqliteMirror {
  constructor(readonly db: DatabaseSync) {}

  prepare(sql: string) {
    const statement = this.db.prepare(sql);
    let args: SqliteInput[] = [];
    const prepared = {
      bind: (...next: unknown[]) => {
        args = next.map(toSqliteInput);
        return prepared;
      },
      run: async () => {
        statement.run(...args);
        return { success: true };
      },
      first: async () => statement.get(...args) ?? null,
      all: async () => ({ results: statement.all(...args) }),
    };
    return prepared;
  }

  async batch(statements: Array<{ run: () => Promise<unknown> }>) {
    const results: unknown[] = [];
    this.db.exec("BEGIN");
    try {
      for (const statement of statements) results.push(await statement.run());
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return results;
  }
}

const DELETION_MIGRATIONS = [
  "0001_init.sql",
  "0007_translation_suggestions.sql",
  "0008_submissions.sql",
  "0015_admin_audit.sql",
  "0023_translation_reviews.sql",
  "0026_clerk_users.sql",
  "0031_jev_panel_verdicts.sql",
  "0040_email_contributions.sql",
  "0041_clerk_verified_emails.sql",
  "0049_item_votes.sql",
  "0072_clerk_sync_attempts.sql",
  "0084_clerk_webhook_ids.sql",
  "0085_admin_audit_actor.sql",
  "0110_user_prefs.sql",
  "0112_submission_anonymous_id.sql",
  "0114_submission_origin.sql",
];

function deletionSchema(migrationDir: string): string {
  return DELETION_MIGRATIONS.map((name) =>
    readFileSync(path.join(migrationDir, name), "utf8")
  ).join("\n");
}

async function signedRequest(
  body: string,
  options: {
    secret?: string;
    type?: string;
    id?: string;
    timestamp?: string;
    headers?: Record<string, string>;
    tamperSignature?: boolean;
  } = {}
) {
  const id = options.id ?? "msg_2abc";
  const timestamp = options.timestamp ?? String(NOW_SEC);
  const signature = await svixSignatureHeader(
    options.secret ?? SECRET,
    id,
    timestamp,
    body
  );
  const headers = new Headers({
    "content-type": "application/json",
    "svix-id": id,
    "svix-timestamp": timestamp,
    "svix-signature": options.tamperSignature
      ? `v1,${Buffer.from("wrong-signature").toString("base64")}`
      : signature,
    ...(options.type ? { "svix-type": options.type } : {}),
    ...options.headers,
  });
  return new Request(`https://aidr.today${CLERK_WEBHOOK_PATH}`, {
    method: "POST",
    headers,
    body,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW_MS);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("decodeClerkWebhookSecret", () => {
  it("accepts a whsec_ key and rejects anything else", () => {
    expect(decodeClerkWebhookSecret(SECRET)?.byteLength).toBe(32);
    expect(decodeClerkWebhookSecret("sk_test_not_a_webhook_secret")).toBeNull();
    expect(decodeClerkWebhookSecret(TOO_SHORT_SECRET)).toBeNull();
    expect(decodeClerkWebhookSecret("")).toBeNull();
  });
});

describe("verifyClerkWebhookSignature", () => {
  it("accepts a correct Svix signature over id.timestamp.body", async () => {
    const body = JSON.stringify(userEvent("user.created"));
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": String(NOW_SEC),
      "svix-signature": await svixSignatureHeader(
        SECRET,
        "msg_1",
        String(NOW_SEC),
        body
      ),
    });

    await expect(
      verifyClerkWebhookSignature({
        headers,
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toEqual({
      verified: true,
      reason: "verified",
      timestamp: NOW_SEC,
    });
  });

  it("rejects a signature that does not match the body", async () => {
    const body = JSON.stringify(userEvent("user.created"));
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": String(NOW_SEC),
      "svix-signature": await svixSignatureHeader(
        SECRET,
        "msg_1",
        String(NOW_SEC),
        JSON.stringify(userEvent("user.deleted"))
      ),
    });

    await expect(
      verifyClerkWebhookSignature({
        headers,
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({ verified: false, reason: "signature_mismatch" });
  });

  it("rejects a replayed delivery outside the tolerance window", async () => {
    const body = "{}";
    const stale = String(NOW_SEC - CLERK_WEBHOOK_TOLERANCE_SECONDS - 60);
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": stale,
      "svix-signature": await svixSignatureHeader(SECRET, "msg_1", stale, body),
    });

    await expect(
      verifyClerkWebhookSignature({
        headers,
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({ verified: false, reason: "stale_timestamp" });
  });

  it("rejects missing headers, a malformed secret, and a bad timestamp", async () => {
    const body = "{}";
    const signature = await svixSignatureHeader(
      SECRET,
      "msg_1",
      String(NOW_SEC),
      body
    );

    await expect(
      verifyClerkWebhookSignature({
        headers: new Headers(),
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({ reason: "missing_headers" });
    await expect(
      verifyClerkWebhookSignature({
        headers: new Headers({
          "svix-id": "msg_1",
          "svix-timestamp": String(NOW_SEC),
          "svix-signature": signature,
        }),
        body,
        secret: "not-a-webhook-secret",
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({ reason: "malformed_secret" });
    await expect(
      verifyClerkWebhookSignature({
        headers: new Headers({
          "svix-id": "msg_1",
          "svix-timestamp": "not-a-timestamp",
          "svix-signature": signature,
        }),
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({ reason: "malformed_timestamp" });
  });

  it("verifies a v1,<base64> signature whose padding ends with =", async () => {
    const body = "{}";
    const id = "msg_pad";
    const timestamp = String(NOW_SEC);
    const header = await svixSignatureHeader(SECRET, id, timestamp, body);
    expect(header).toMatch(/^v1,[A-Za-z0-9+/]+={1,2}$/);

    await expect(
      verifyClerkWebhookSignature({
        headers: new Headers({
          "svix-id": id,
          "svix-timestamp": timestamp,
          "svix-signature": header,
        }),
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({
      verified: true,
      reason: "verified",
      timestamp: NOW_SEC,
    });
  });

  it("accepts any matching v1 entry in a rotated signature list", async () => {
    const body = "{}";
    const good = await svixSignatureHeader(
      SECRET,
      "msg_1",
      String(NOW_SEC),
      body
    );
    const headers = new Headers({
      "svix-id": "msg_1",
      "svix-timestamp": String(NOW_SEC),
      "svix-signature": `v1,${Buffer.from("stale-rotation").toString("base64")} ${good}`,
    });

    await expect(
      verifyClerkWebhookSignature({
        headers,
        body,
        secret: SECRET,
        nowMs: NOW_MS,
      })
    ).resolves.toMatchObject({ verified: true });
  });
});

describe("parseClerkUserEvent", () => {
  it("maps the three user lifecycle events", () => {
    const created = parseClerkUserEvent(
      userEvent("user.created"),
      "user.created",
      500
    );
    expect(created).toMatchObject({
      ok: true,
      result: {
        action: "handled",
        event: {
          type: "user.created",
          id: "user_2abc",
          receivedAt: 500,
          row: {
            id: "user_2abc",
            email: "duyet@example.com",
            createdAt: 1_700_000_000,
            updatedAt: 500,
          },
        },
      },
    });

    const deleted = parseClerkUserEvent(
      { data: { id: "user_2abc" } },
      "user.deleted",
      600
    );
    expect(deleted).toMatchObject({
      ok: true,
      result: { action: "handled", event: { type: "user.deleted", row: null } },
    });
  });

  it("ignores non-user events and rejects unusable payloads", () => {
    expect(
      parseClerkUserEvent({ data: { id: "user_1" } }, "session.created", 1)
    ).toEqual({
      ok: true,
      result: { action: "ignored", type: "session.created" },
    });
    expect(parseClerkUserEvent({}, null, 1)).toEqual({
      ok: false,
      error: "missing event type",
    });
    expect(parseClerkUserEvent("nope", "user.created", 1)).toEqual({
      ok: false,
      error: "invalid payload",
    });
    expect(parseClerkUserEvent({}, "user.created", 1)).toEqual({
      ok: false,
      error: "missing event data",
    });
    expect(
      parseClerkUserEvent(
        { data: { id: "../../etc/passwd" } },
        "user.created",
        1
      )
    ).toEqual({ ok: false, error: "invalid user id" });
    expect(CLERK_USER_ID_PATTERN.test("user_2abc")).toBe(true);
    expect(CLERK_USER_ID_PATTERN.test("user_")).toBe(false);
  });

  it("reads the event type from the Svix header, then the body", () => {
    expect(
      clerkEventType(new Headers({ "svix-type": "user.updated" }), {})
    ).toBe("user.updated");
    expect(clerkEventType(new Headers(), { type: "user.deleted" })).toBe(
      "user.deleted"
    );
    expect(clerkEventType(new Headers(), {})).toBeNull();
  });

  it("refuses an unsigned svix-type header that contradicts the signed body type", () => {
    expect(
      clerkEventType(new Headers({ "svix-type": "user.deleted" }), {
        type: "user.created",
      })
    ).toBeNull();
    expect(
      clerkEventType(new Headers({ "svix-type": "user.created" }), {
        type: "user.created",
      })
    ).toBe("user.created");
  });
});

describe("handleClerkWebhook", () => {
  it("upserts a verified user.created delivery into D1", async () => {
    const { db, statements } = fakeDb();
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.created")), {
        type: "user.created",
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      action: "upserted",
    });
    expect(statements).toHaveLength(4);
    expect(statements[0].sql).toContain(CLERK_USER_UPSERT_SQL);
    expect(statements[1].sql).toContain("DELETE FROM clerk_verified_emails");
    expect(statements[0].args).toEqual([
      "user_2abc",
      "duyet@example.com",
      0, // the fixture's address carries no Clerk verification
      1_700_000_000,
      NOW_SEC,
      1_700_000_500,
    ]);
    expect(statements[2].sql).toContain(
      "INSERT OR IGNORE INTO clerk_webhook_ids"
    );
    expect(statements[2].args).toEqual(["msg_2abc", NOW_SEC]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("erases a verified user.deleted delivery in one batch", async () => {
    const { db, statements } = fakeDb();
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.deleted")), {
        type: "user.deleted",
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      action: "deleted",
    });
    const erasure = statements.slice(0, -2);
    const sql = erasure.map((entry) => entry.sql).join("\n");
    for (const fragment of [
      "email = NULL",
      "DELETE FROM clerk_verified_emails WHERE user_id = ?",
      "DELETE FROM item_votes WHERE user_id = ?",
      "UPDATE submissions",
      "anonymous_id = NULL",
      "UPDATE translation_suggestions",
      "DELETE FROM user_prefs WHERE user_id = ?",
      "DELETE FROM contributor_emails WHERE user_id = ?",
      "DELETE FROM contributor_email_sends WHERE user_id = ?",
      "UPDATE inbound_emails",
      "DELETE FROM clerk_sync_attempts WHERE user_id = ?",
      "UPDATE admin_audit SET actor = NULL",
      "UPDATE jev_panel_verdicts SET override_actor = NULL",
      "UPDATE translations SET qa_reviewer_model = NULL",
    ]) {
      expect(sql).toContain(fragment);
    }
    expect(erasure).toHaveLength(13);
    expect(statements[0]?.args).toEqual([
      "user_2abc",
      NOW_SEC,
      NOW_SEC,
      NOW_SEC,
    ]);
    expect(statements[1]?.args).toEqual(["user_2abc"]);
    expect(statements.at(-3)?.args).toEqual(["human:clerk:user_2abc"]);
    expect(statements.at(-2)?.sql).toContain(
      "INSERT OR IGNORE INTO clerk_webhook_ids"
    );
  });

  it("wipes the reader's story agent, and answers 500 when that fails", async () => {
    const purge = vi.fn(async () => {});
    const names: string[] = [];
    const deliver = async (db: D1Database) =>
      handleClerkWebhook(
        await signedRequest(JSON.stringify(userEvent("user.deleted")), {
          type: "user.deleted",
        }),
        {
          DB: db,
          CLERK_WEBHOOK_SECRET: SECRET,
          STORY_AGENT: {
            idFromName: (name: string) => {
              names.push(name);
              return name;
            },
            get: () => ({ purge }),
          } as never,
        }
      );
    expect((await deliver(fakeDb().db)).status).toBe(200);
    expect(names).toEqual(["user_2abc"]);
    expect(purge).toHaveBeenCalledOnce();

    purge.mockRejectedValueOnce(new Error("unreachable"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, statements } = fakeDb();
    expect((await deliver(db)).status).toBe(500);
    expect(
      statements.some(({ sql }) => sql.includes("clerk_webhook_ids (svix_id"))
    ).toBe(false);
  });

  it("rejects a bad signature with 401 and writes nothing", async () => {
    const { db, statements } = fakeDb();
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.created")), {
        type: "user.created",
        tamperSignature: true,
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "invalid signature",
    });
    expect(statements).toEqual([]);
  });

  it("rejects a delivery signed with a different secret", async () => {
    const { db, statements } = fakeDb();
    const other = fixtureSecret("1".repeat(32));
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.created")), {
        type: "user.created",
        secret: other,
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(401);
    expect(statements).toEqual([]);
  });

  it("rejects a request with no Svix headers at all", async () => {
    const { db, statements } = fakeDb();
    const request = new Request(`https://aidr.today${CLERK_WEBHOOK_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(userEvent("user.created")),
    });
    const response = await handleClerkWebhook(request, {
      DB: db,
      CLERK_WEBHOOK_SECRET: SECRET,
    });

    expect(response.status).toBe(401);
    expect(statements).toEqual([]);
  });

  it("fails closed when the signing secret is not configured", async () => {
    const { db, statements } = fakeDb();
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.created"))),
      { DB: db }
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "clerk webhook not configured",
    });
    expect(statements).toEqual([]);
  });

  it("acknowledges events that are not account lifecycle events", async () => {
    const { db, statements } = fakeDb();
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify({ data: { id: "sess_1" } }), {
        type: "session.created",
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      action: "ignored",
    });
    expect(statements).toEqual([]);
  });

  it("rejects a signed but unusable payload with 400", async () => {
    const { db, statements } = fakeDb();
    const invalidJson = await handleClerkWebhook(
      await signedRequest("not json", { type: "user.created" }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );
    expect(invalidJson.status).toBe(400);

    const invalidUser = await handleClerkWebhook(
      await signedRequest(JSON.stringify({ data: { id: "nope" } }), {
        type: "user.created",
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );
    expect(invalidUser.status).toBe(400);
    expect(statements).toEqual([]);
  });

  it("rejects an oversized body before parsing or writing", async () => {
    const { db, statements } = fakeDb();
    const response = await handleClerkWebhook(
      await signedRequest(
        JSON.stringify(
          userEvent("user.created", {
            padding: "x".repeat(CLERK_WEBHOOK_MAX_BODY_BYTES),
          })
        ),
        { type: "user.created" }
      ),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(413);
    expect(statements).toEqual([]);
  });

  it("returns 500 on a D1 write failure so Clerk redelivers", async () => {
    const { db } = fakeDb({ failOn: new Error("D1 write failed") });
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.created")), {
        type: "user.created",
      }),
      { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "sync failed" });
  });

  it("leaves a deleted account deleted when user.updated is older", async () => {
    const sqlite = new DatabaseSync(":memory:");
    const migrationDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../migrations"
    );
    sqlite.exec(deletionSchema(migrationDir));
    const db = new SqliteMirror(sqlite) as unknown as D1Database;
    const deletedAt = NOW_SEC - 20;
    const staleAt = NOW_SEC - 100;
    try {
      const created = await handleClerkWebhook(
        await signedRequest(
          JSON.stringify(verifiedUser("user.created", "keep@example.com")),
          {
            type: "user.created",
            id: "msg_created",
            timestamp: String(NOW_SEC - 200),
          }
        ),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
      expect(created.status).toBe(200);

      const deleted = await handleClerkWebhook(
        await signedRequest(JSON.stringify(userEvent("user.deleted")), {
          type: "user.deleted",
          id: "msg_deleted",
          timestamp: String(deletedAt),
        }),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
      expect(deleted.status).toBe(200);

      const stale = await handleClerkWebhook(
        await signedRequest(
          JSON.stringify(verifiedUser("user.updated", "back@example.com")),
          { type: "user.updated", id: "msg_stale", timestamp: String(staleAt) }
        ),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
      expect(stale.status).toBe(200);
      await expect(stale.json()).resolves.toEqual({
        received: true,
        action: "upserted",
      });

      const row = sqlite
        .prepare("SELECT email, deleted_at FROM clerk_users WHERE id = ?")
        .get("user_2abc") as { email: string | null; deleted_at: number };
      expect(row).toEqual({ email: null, deleted_at: deletedAt });
      const emails = sqlite
        .prepare(
          "SELECT email FROM clerk_verified_emails WHERE user_id = ? ORDER BY email"
        )
        .all("user_2abc") as { email: string }[];
      expect(emails).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("drops votes and identifying columns, and a later event does not restore them", async () => {
    const sqlite = new DatabaseSync(":memory:");
    const migrationDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../migrations"
    );
    sqlite.exec(deletionSchema(migrationDir));
    const db = new SqliteMirror(sqlite) as unknown as D1Database;
    const deliver = async (
      event: ReturnType<typeof userEvent>,
      id: string,
      timestamp: number
    ) =>
      handleClerkWebhook(
        await signedRequest(JSON.stringify(event), {
          type: event.type,
          id,
          timestamp: String(timestamp),
        }),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
    try {
      expect(
        (
          await deliver(
            verifiedUser("user.created", "keep@example.com"),
            "msg_created",
            NOW_SEC - 200
          )
        ).status
      ).toBe(200);
      sqlite.exec(`
        INSERT INTO clerk_users (id, email, email_verified, created_at, updated_at)
        VALUES ('user_other', 'other@example.com', 1, 1, 1);
        INSERT INTO clerk_verified_emails (user_id, email)
        VALUES ('user_other', 'other@example.com');
        INSERT INTO item_votes (item_id, user_id, value, updated_at) VALUES
          ('story1', 'user_2abc', 1, 1),
          ('story1', 'user_other', -1, 1);
        INSERT INTO submissions (
          id, url, title, user_id, user_name, ip_hash, anonymous_id,
          origin, origin_detail, created_at
        ) VALUES
          ('s1', 'https://example.com/a', 'From email', 'user_2abc', 'Duyet',
           'hash-a', 'anon-1', 'email', '{"from_domain":"example.com"}', 1),
          ('s2', 'https://example.com/b', 'From the app', 'user_2abc', 'Duyet',
           'hash-a', 'anon-1', 'ios.app', '{"client":"ios-app"}', 1),
          ('s3', 'https://example.com/c', 'Someone else', 'user_other', 'Other',
           'hash-b', 'anon-2', 'web', NULL, 1);
        INSERT INTO translation_suggestions (
          id, item_id, suggestion, user_id, user_name, ip_hash, created_at
        ) VALUES
          ('g1', 'story1', 'better title', 'user_2abc', 'Duyet', 'hash-a', 1),
          ('g2', 'story1', 'keep me', 'user_other', 'Other', 'hash-b', 1);
        INSERT INTO user_prefs (user_id, doc, schema_version, revision, created_at, updated_at)
        VALUES ('user_2abc', '{}', 1, 1, 1, 1), ('user_other', '{}', 1, 1, 1, 1);
        INSERT INTO contributor_emails (id, user_id, email, created_at)
        VALUES ('c1', 'user_2abc', 'extra@example.com', 1),
               ('c2', 'user_other', 'other-extra@example.com', 1);
        INSERT INTO contributor_email_sends (id, user_id, created_at)
        VALUES ('send1', 'user_2abc', 1);
        INSERT INTO inbound_emails (
          id, received_at, status, sender_hash, user_id, sender_email
        ) VALUES ('m1', 1, 'processed', 'sender-hash', 'user_2abc', 'keep@example.com');
        INSERT INTO clerk_sync_attempts (user_id, last_at) VALUES ('user_2abc', 1);
        INSERT INTO admin_audit (ts, action, actor) VALUES
          (1, 'items.push', 'clerk:user_2abc'),
          (1, 'items.push', 'admin-token');
        INSERT INTO jev_panel_verdicts (
          id, created_at, run_id, purpose, subject_id, panel_id, idempotency_key,
          status, recommendation, outcome_kind, outcome_reason, quorum_reached,
          votes_json, override_actor
        ) VALUES (
          'j1', 1, 'run', 'score', 'story1', 'panel', 'key',
          'ok', 'ok', 'ok', 'ok', 1, '[]', 'clerk:user_2abc'
        );
        INSERT INTO translations (item_id, lang, title, qa_reviewer_model)
        VALUES ('story1', 'vi', 'Tin', 'human:clerk:user_2abc');
      `);

      const deletedAt = NOW_SEC - 30;
      expect(
        (await deliver(userEvent("user.deleted"), "msg_deleted", deletedAt))
          .status
      ).toBe(200);
      expect(
        (await deliver(userEvent("user.deleted"), "msg_deleted_again", NOW_SEC))
          .status
      ).toBe(200);
      const restored = await deliver(
        verifiedUser("user.updated", "back@example.com"),
        "msg_newer",
        NOW_SEC
      );
      expect(restored.status).toBe(200);

      const account = sqlite
        .prepare(
          "SELECT email, email_verified, deleted_at FROM clerk_users WHERE id = 'user_2abc'"
        )
        .get() as {
        email: string | null;
        email_verified: number;
        deleted_at: number;
      };
      expect(account).toEqual({
        email: null,
        email_verified: 0,
        deleted_at: deletedAt,
      });
      expect(
        sqlite
          .prepare(
            "SELECT COUNT(*) AS c FROM clerk_users WHERE deleted_at IS NULL"
          )
          .get()
      ).toEqual({ c: 1 });
      expect(
        sqlite
          .prepare("SELECT email FROM clerk_users WHERE id = 'user_other'")
          .get()
      ).toEqual({ email: "other@example.com" });
      expect(
        sqlite
          .prepare("SELECT email FROM clerk_verified_emails ORDER BY email")
          .all()
      ).toEqual([{ email: "other@example.com" }]);
      expect(
        sqlite
          .prepare("SELECT user_id, value FROM item_votes ORDER BY user_id")
          .all()
      ).toEqual([{ user_id: "user_other", value: -1 }]);
      expect(
        sqlite
          .prepare(
            `SELECT id, title, user_id, user_name, ip_hash, anonymous_id, origin_detail
             FROM submissions ORDER BY id`
          )
          .all()
      ).toEqual([
        {
          id: "s1",
          title: "From email",
          user_id: null,
          user_name: null,
          ip_hash: null,
          anonymous_id: null,
          origin_detail: null,
        },
        {
          id: "s2",
          title: "From the app",
          user_id: null,
          user_name: null,
          ip_hash: null,
          anonymous_id: null,
          origin_detail: '{"client":"ios-app"}',
        },
        {
          id: "s3",
          title: "Someone else",
          user_id: "user_other",
          user_name: "Other",
          ip_hash: "hash-b",
          anonymous_id: "anon-2",
          origin_detail: null,
        },
      ]);
      expect(
        sqlite
          .prepare(
            `SELECT id, suggestion, user_id, user_name, ip_hash
             FROM translation_suggestions ORDER BY id`
          )
          .all()
      ).toEqual([
        {
          id: "g1",
          suggestion: "better title",
          user_id: null,
          user_name: null,
          ip_hash: null,
        },
        {
          id: "g2",
          suggestion: "keep me",
          user_id: "user_other",
          user_name: "Other",
          ip_hash: "hash-b",
        },
      ]);
      expect(
        sqlite.prepare("SELECT user_id FROM user_prefs ORDER BY user_id").all()
      ).toEqual([{ user_id: "user_other" }]);
      expect(
        sqlite.prepare("SELECT email FROM contributor_emails").all()
      ).toEqual([{ email: "other-extra@example.com" }]);
      expect(
        sqlite
          .prepare("SELECT COUNT(*) AS c FROM contributor_email_sends")
          .get()
      ).toEqual({ c: 0 });
      expect(
        sqlite
          .prepare(
            "SELECT user_id, sender_email, sender_hash FROM inbound_emails"
          )
          .get()
      ).toEqual({
        user_id: null,
        sender_email: null,
        sender_hash: "sender-hash",
      });
      expect(
        sqlite.prepare("SELECT COUNT(*) AS c FROM clerk_sync_attempts").get()
      ).toEqual({ c: 0 });
      expect(sqlite.prepare("SELECT actor FROM admin_audit").all()).toEqual(
        expect.arrayContaining([{ actor: "admin-token" }, { actor: null }])
      );
      expect(
        sqlite.prepare("SELECT COUNT(*) AS c FROM admin_audit").get()
      ).toEqual({
        c: 2,
      });
      expect(
        sqlite.prepare("SELECT override_actor FROM jev_panel_verdicts").get()
      ).toEqual({ override_actor: null });
      expect(
        sqlite.prepare("SELECT qa_reviewer_model FROM translations").get()
      ).toEqual({ qa_reviewer_model: null });
    } finally {
      sqlite.close();
    }
  });

  it("keeps a deletion that arrives before user.created", async () => {
    const sqlite = new DatabaseSync(":memory:");
    const migrationDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../migrations"
    );
    sqlite.exec(deletionSchema(migrationDir));
    const db = new SqliteMirror(sqlite) as unknown as D1Database;
    const createdEvent = verifiedUser("user.created", "early@example.com");
    createdEvent.data.id = "user_9early";
    try {
      const deleted = await handleClerkWebhook(
        await signedRequest(
          JSON.stringify(userEvent("user.deleted", { id: "user_9early" })),
          {
            type: "user.deleted",
            id: "msg_early_delete",
            timestamp: String(NOW_SEC - 10),
          }
        ),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
      expect(deleted.status).toBe(200);
      const again = await handleClerkWebhook(
        await signedRequest(
          JSON.stringify(userEvent("user.deleted", { id: "user_9early" })),
          {
            type: "user.deleted",
            id: "msg_early_delete",
            timestamp: String(NOW_SEC - 10),
          }
        ),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
      expect(again.status).toBe(200);
      await expect(again.json()).resolves.toMatchObject({
        action: "duplicate",
      });
      const created = await handleClerkWebhook(
        await signedRequest(JSON.stringify(createdEvent), {
          type: "user.created",
          id: "msg_early_create",
          timestamp: String(NOW_SEC),
        }),
        { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
      );
      expect(created.status).toBe(200);
      expect(
        sqlite
          .prepare(
            "SELECT email, deleted_at FROM clerk_users WHERE id = 'user_9early'"
          )
          .get()
      ).toEqual({ email: null, deleted_at: NOW_SEC - 10 });
      expect(
        sqlite
          .prepare(
            "SELECT COUNT(*) AS c FROM clerk_users WHERE deleted_at IS NULL"
          )
          .get()
      ).toEqual({ c: 0 });
      expect(
        sqlite.prepare("SELECT COUNT(*) AS c FROM clerk_verified_emails").get()
      ).toEqual({ c: 0 });
    } finally {
      sqlite.close();
    }
  });

  describe("replay safety (B5)", () => {
    function mirror() {
      const sqlite = new DatabaseSync(":memory:");
      const migrationDir = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../migrations"
      );
      sqlite.exec(
        [
          "0026_clerk_users.sql",
          "0040_email_contributions.sql",
          "0041_clerk_verified_emails.sql",
          "0084_clerk_webhook_ids.sql",
          "0110_user_prefs.sql",
        ]
          .map((name) => readFileSync(path.join(migrationDir, name), "utf8"))
          .join("\n")
      );
      const db = new SqliteMirror(sqlite) as unknown as D1Database;
      const deliver = async (
        event: ReturnType<typeof verifiedUser>,
        id: string,
        timestamp = NOW_SEC
      ) => {
        const response = await handleClerkWebhook(
          await signedRequest(JSON.stringify(event), {
            type: event.type,
            id,
            timestamp: String(timestamp),
          }),
          { DB: db, CLERK_WEBHOOK_SECRET: SECRET }
        );
        const body = (await response.json()) as { action?: string };
        return body.action ?? `status ${response.status}`;
      };
      const state = () =>
        sqlite
          .prepare(
            "SELECT email, email_verified AS verified FROM clerk_users WHERE id = 'user_2abc'"
          )
          .get() as { email: string; verified: number };
      const verifiedEmails = () =>
        (
          sqlite
            .prepare("SELECT email FROM clerk_verified_emails ORDER BY email")
            .all() as { email: string }[]
        ).map((entry) => entry.email);
      return { sqlite, db, deliver, state, verifiedEmails };
    }

    const at = (event: ReturnType<typeof verifiedUser>, updatedMs: number) => ({
      ...event,
      data: { ...event.data, updated_at: updatedMs },
    });

    it("acknowledges a redelivered svix-id without writing again", async () => {
      const t = mirror();
      try {
        const event = verifiedUser("user.created", "first@example.com");
        expect(await t.deliver(event, "msg_one")).toBe("upserted");
        t.sqlite.exec("UPDATE clerk_users SET email = 'edited@example.com'");

        expect(await t.deliver(event, "msg_one")).toBe("duplicate");
        expect(t.state().email).toBe("edited@example.com");
      } finally {
        t.sqlite.close();
      }
    });

    it("does not record the svix-id when the write failed, so the retry runs", async () => {
      const t = mirror();
      try {
        t.sqlite.exec("ALTER TABLE clerk_users RENAME TO clerk_users_gone");
        const event = verifiedUser("user.created", "first@example.com");
        expect(await t.deliver(event, "msg_retry")).toBe("status 500");
        expect(
          t.sqlite.prepare("SELECT COUNT(*) AS c FROM clerk_webhook_ids").get()
        ).toEqual({ c: 0 });

        t.sqlite.exec("ALTER TABLE clerk_users_gone RENAME TO clerk_users");
        expect(await t.deliver(event, "msg_retry")).toBe("upserted");
      } finally {
        t.sqlite.close();
      }
    });

    it("drops an older user.updated that arrives after a newer one", async () => {
      const t = mirror();
      try {
        const base = verifiedUser("user.updated", "new@example.com");
        await t.deliver(at(base, 2_000_000_000_000), "msg_new");
        const older = at(
          verifiedUser("user.updated", "old@example.com"),
          1_900_000_000_000
        );
        expect(await t.deliver(older, "msg_old", NOW_SEC + 5)).toBe("upserted");

        expect(t.state()).toEqual({ email: "new@example.com", verified: 1 });
        expect(t.verifiedEmails()).toEqual(["new@example.com"]);
      } finally {
        t.sqlite.close();
      }
    });

    it("applies a newer event and one with an equal updated_at", async () => {
      const t = mirror();
      try {
        const stamp = 2_000_000_000_000;
        await t.deliver(
          at(verifiedUser("user.created", "a@example.com"), stamp),
          "msg_a"
        );
        await t.deliver(
          at(verifiedUser("user.updated", "b@example.com"), stamp),
          "msg_b"
        );
        expect(t.state().email).toBe("b@example.com");
        expect(t.verifiedEmails()).toEqual(["b@example.com"]);

        await t.deliver(
          at(verifiedUser("user.updated", "c@example.com"), stamp + 1000),
          "msg_c"
        );
        expect(t.state().email).toBe("c@example.com");
      } finally {
        t.sqlite.close();
      }
    });

    it("still applies an event whose payload has no updated_at", async () => {
      const t = mirror();
      try {
        await t.deliver(
          at(verifiedUser("user.created", "a@example.com"), 2_000_000_000_000),
          "msg_a"
        );
        const bare = verifiedUser("user.updated", "b@example.com");
        const { updated_at: _omit, ...data } = bare.data;
        await t.deliver({ ...bare, data } as typeof bare, "msg_b");
        expect(t.state().email).toBe("b@example.com");
      } finally {
        t.sqlite.close();
      }
    });
  });

  it("reports a missing D1 binding instead of dropping the event", async () => {
    const response = await handleClerkWebhook(
      await signedRequest(JSON.stringify(userEvent("user.created")), {
        type: "user.created",
      }),
      { CLERK_WEBHOOK_SECRET: SECRET }
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "D1 binding DB not configured",
    });
  });
});
