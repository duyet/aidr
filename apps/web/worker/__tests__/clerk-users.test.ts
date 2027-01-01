import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  backfillClerkUsers,
  CLERK_USER_UPSERT_SQL,
  CLERK_USERS_COUNT_SQL,
  clerkUserEmail,
  countClerkUsers,
  listVerifiedEmails,
  parseClerkUserList,
  parseClerkUserTotal,
  syncClerkUserById,
  upsertClerkUser,
  upsertClerkUsers,
} from "../clerk-users.js";

const migrationFile = (name: string) =>
  readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../migrations",
      name
    ),
    "utf8"
  );
const migration = `${migrationFile("0026_clerk_users.sql")}\n${migrationFile("0040_email_contributions.sql")}\n${migrationFile("0041_clerk_verified_emails.sql")}\n${migrationFile("0072_clerk_sync_attempts.sql")}\n${migrationFile("0084_clerk_webhook_ids.sql")}`;

type SqliteInput = null | number | bigint | string | NodeJS.ArrayBufferView;

interface ClerkRow {
  id: string;
  email: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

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

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}

  prepare(sql: string) {
    const statement = this.db.prepare(sql);
    let args: SqliteInput[] = [];
    const prepared = {
      bind: (...next: unknown[]) => {
        args = next.map(toSqliteInput);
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
    return results as Array<{ meta: { changes: number } }>;
  }
}

function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(migration);
  return { db: new SqliteD1(sqlite), close: () => sqlite.close() };
}

async function markDeleted(
  db: Pick<D1Database, "prepare">,
  id: string,
  at: number
): Promise<void> {
  await db
    .prepare(
      "UPDATE clerk_users SET deleted_at = ?, updated_at = ? WHERE id = ?"
    )
    .bind(at, at, id)
    .run();
}

function row() {
  const { db, close } = makeDb();
  return {
    db: db as unknown as D1Database,
    read(): ClerkRow[] {
      return db.db
        .prepare(
          "SELECT id, email, created_at, updated_at, deleted_at FROM clerk_users ORDER BY id"
        )
        .all() as unknown as ClerkRow[];
    },
    close,
  };
}

const user = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  email_addresses: [{ id: "e1", email_address: "duyet@example.com" }],
  primary_email_address_id: "e1",
  created_at: 1_700_000_000_000,
  ...over,
});

describe("clerk_users mirror", () => {
  it("counts live accounts and leaves soft-deleted rows out of the total", async () => {
    const store = row();
    try {
      await upsertClerkUsers(store.db, [
        { id: "user_a", email: "a@example.com", createdAt: 10, updatedAt: 10 },
        { id: "user_b", email: "b@example.com", createdAt: 20, updatedAt: 20 },
      ]);
      await markDeleted(store.db, "user_b", 30);

      expect(await countClerkUsers(store.db)).toBe(1);
      expect(store.read()).toEqual([
        {
          id: "user_a",
          email: "a@example.com",
          created_at: 10,
          updated_at: 10,
          deleted_at: null,
        },
        {
          id: "user_b",
          email: "b@example.com",
          created_at: 20,
          updated_at: 30,
          deleted_at: 30,
        },
      ]);
      expect(CLERK_USERS_COUNT_SQL).toContain("WHERE deleted_at IS NULL");
    } finally {
      store.close();
    }
  });

  it("is replay-safe: a redelivered create upserts one row, not two", async () => {
    const store = row();
    try {
      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "old@example.com",
        createdAt: 10,
        updatedAt: 10,
      });
      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "new@example.com",
        createdAt: 999,
        updatedAt: 40,
      });

      expect(store.read()).toEqual([
        {
          id: "user_a",
          email: "new@example.com",
          created_at: 10,
          updated_at: 40,
          deleted_at: null,
        },
      ]);
      expect(CLERK_USER_UPSERT_SQL).toContain("ON CONFLICT(id) DO UPDATE SET");
    } finally {
      store.close();
    }
  });

  it("keeps a deletion when user.updated is older than deleted_at", async () => {
    const store = row();
    try {
      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "keep@example.com",
        emailVerified: true,
        verifiedEmails: ["keep@example.com"],
        createdAt: 10,
        updatedAt: 10,
      });
      await markDeleted(store.db, "user_a", 100);

      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "back@example.com",
        emailVerified: true,
        verifiedEmails: ["back@example.com"],
        createdAt: 10,
        updatedAt: 50,
      });

      expect(await countClerkUsers(store.db)).toBe(0);
      expect(store.read()[0]?.deleted_at).toBe(100);
      const emails = await store.db
        .prepare(
          "SELECT email FROM clerk_verified_emails WHERE user_id = ? ORDER BY email"
        )
        .bind("user_a")
        .all<{ email: string }>();
      expect(emails.results).toEqual([{ email: "keep@example.com" }]);

      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "live@example.com",
        emailVerified: true,
        verifiedEmails: ["live@example.com"],
        createdAt: 10,
        updatedAt: 150,
      });
      expect(await countClerkUsers(store.db)).toBe(1);
      expect(store.read()[0]?.deleted_at).toBeNull();
      const restored = await store.db
        .prepare(
          "SELECT email FROM clerk_verified_emails WHERE user_id = ? ORDER BY email"
        )
        .bind("user_a")
        .all<{ email: string }>();
      expect(restored.results).toEqual([{ email: "live@example.com" }]);
    } finally {
      store.close();
    }
  });

  it("does not let a later upsert restore a scrubbed account", async () => {
    const store = row();
    try {
      await store.db
        .prepare(
          `INSERT INTO clerk_users (
             id, email, email_verified, created_at, updated_at, deleted_at
           ) VALUES ('user_a', NULL, 0, 10, 100, 100)`
        )
        .run();
      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "back@example.com",
        emailVerified: true,
        verifiedEmails: ["back@example.com"],
        createdAt: 10,
        updatedAt: 500,
        sourceUpdatedAt: 500,
      });

      expect(await countClerkUsers(store.db)).toBe(0);
      expect(store.read()[0]).toMatchObject({
        email: null,
        deleted_at: 100,
        created_at: 10,
      });
      expect(await listVerifiedEmails(store.db, "user_a")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("restores an account that Clerk reports as updated after a delete", async () => {
    const store = row();
    try {
      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "a@example.com",
        createdAt: 10,
        updatedAt: 10,
      });
      await markDeleted(store.db, "user_a", 20);
      expect(await countClerkUsers(store.db)).toBe(0);

      await upsertClerkUser(store.db, {
        id: "user_a",
        email: "a@example.com",
        createdAt: 10,
        updatedAt: 30,
      });
      expect(await countClerkUsers(store.db)).toBe(1);
      expect(store.read()[0].deleted_at).toBeNull();
    } finally {
      store.close();
    }
  });

  it("batches a page in one round-trip and skips an empty page", async () => {
    const store = row();
    try {
      await upsertClerkUsers(store.db, []);
      expect(store.read()).toEqual([]);
    } finally {
      store.close();
    }
  });
});

describe("upsertClerkUser source_updated_at guard (B5)", () => {
  const read = (store: ReturnType<typeof row>) =>
    store
      .read()
      .map((entry) => entry.email)
      .join();

  it("keeps newer state when an older source_updated_at arrives later", async () => {
    const store = row();
    try {
      const base = { id: "user_a", createdAt: 10, updatedAt: 500 };
      await upsertClerkUser(store.db, {
        ...base,
        email: "new@example.com",
        emailVerified: true,
        verifiedEmails: ["new@example.com"],
        sourceUpdatedAt: 200,
      });
      await upsertClerkUser(store.db, {
        ...base,
        email: "old@example.com",
        emailVerified: false,
        verifiedEmails: ["old@example.com"],
        updatedAt: 900,
        sourceUpdatedAt: 100,
      });

      expect(read(store)).toBe("new@example.com");
      expect(await listVerifiedEmails(store.db, "user_a")).toEqual([
        "new@example.com",
      ]);
    } finally {
      store.close();
    }
  });

  it("applies an equal source_updated_at and a row without one", async () => {
    const store = row();
    try {
      const base = { id: "user_a", createdAt: 10, updatedAt: 500 };
      await upsertClerkUser(store.db, {
        ...base,
        email: "a@example.com",
        sourceUpdatedAt: 200,
      });
      await upsertClerkUser(store.db, {
        ...base,
        email: "b@example.com",
        sourceUpdatedAt: 200,
      });
      expect(read(store)).toBe("b@example.com");

      await upsertClerkUser(store.db, { ...base, email: "c@example.com" });
      expect(read(store)).toBe("c@example.com");
    } finally {
      store.close();
    }
  });
});

describe("parseClerkUserList", () => {
  it("keeps only real Clerk user ids and prefers the primary email", () => {
    const rows = parseClerkUserList(
      {
        data: [
          user("user_a", {
            email_addresses: [
              { id: "other", email_address: "spam@example.com" },
              {
                id: "primary",
                email_address: "duyet@example.com",
                verification: { status: "verified" },
              },
            ],
            primary_email_address_id: "primary",
          }),
          user("not-a-clerk-id"),
          { id: "user_b" },
          null,
        ],
      },
      500
    );

    expect(rows).toEqual([
      {
        id: "user_a",
        email: "duyet@example.com",
        emailVerified: true,
        verifiedEmails: ["duyet@example.com"],
        createdAt: 1_700_000_000,
        updatedAt: 500,
      },
      {
        id: "user_b",
        email: null,
        emailVerified: false,
        verifiedEmails: [],
        createdAt: 500,
        updatedAt: 500,
      },
    ]);
  });

  it("falls back to first-seen time instead of guessing a creation date", () => {
    const [parsed] = parseClerkUserList({ data: [{ id: "user_a" }] }, 4242);
    expect(parsed?.createdAt).toBe(4242);
    expect(parsed?.updatedAt).toBe(4242);
  });

  it("parses the bare array the live Clerk Backend API returns and flags verified emails", () => {
    const rows = parseClerkUserList(
      [
        {
          id: "user_live1",
          primary_email_address_id: "idn_1",
          email_addresses: [
            {
              id: "idn_1",
              email_address: "a@example.com",
              verification: { status: "verified" },
            },
          ],
        },
        {
          id: "user_live2",
          email_addresses: [
            {
              id: "idn_2",
              email_address: "b@example.com",
              verification: { status: "unverified" },
            },
          ],
        },
      ],
      1_700_000_000
    );
    expect(rows.map((r) => [r.id, r.emailVerified])).toEqual([
      ["user_live1", true],
      ["user_live2", false],
    ]);
  });

  it("returns nothing for a payload without a user list", () => {
    expect(parseClerkUserList(null, 1)).toEqual([]);
    expect(parseClerkUserList({ data: "nope" }, 1)).toEqual([]);
  });
});

describe("clerkUserEmail", () => {
  it("rejects malformed or oversized addresses instead of storing them", () => {
    expect(clerkUserEmail({ email_addresses: [] })).toBeNull();
    expect(
      clerkUserEmail({ email_addresses: [{ email_address: "not-an-email" }] })
    ).toBeNull();
    expect(
      clerkUserEmail({
        email_addresses: [{ email_address: `${"a".repeat(400)}@example.com` }],
      })
    ).toBeNull();
    expect(
      clerkUserEmail({ email_addresses: [{ email_address: " duyet@x.io " }] })
    ).toBe("duyet@x.io");
  });
});

describe("parseClerkUserTotal", () => {
  it("accepts Clerk's aggregate total but never infers from the page length", () => {
    expect(
      parseClerkUserTotal({ data: [{ id: "user_1" }], total_count: 37 })
    ).toBe(37);
    expect(parseClerkUserTotal({ data: [{ id: "user_1" }] })).toBeNull();
    expect(parseClerkUserTotal({ total_count: -1 })).toBeNull();
    expect(parseClerkUserTotal({ total_count: 1.5 })).toBeNull();
    expect(parseClerkUserTotal(null)).toBeNull();
  });
});

describe("backfillClerkUsers", () => {
  it("reports unconfigured instead of calling Clerk without a secret", async () => {
    const fetcher = vi.fn();
    await expect(
      backfillClerkUsers({ DB: {} as D1Database }, fetcher)
    ).resolves.toEqual({
      status: "unconfigured",
      synced: 0,
      pages: 0,
      total: null,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("pages the Backend API into D1 and reports Clerk's own total", async () => {
    const store = row();
    const firstPage = Array.from({ length: 100 }, (_, index) =>
      user(`user_${index}`)
    );
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: firstPage, total_count: 101 }), {
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: [user("user_last")], total_count: 101 }),
          { headers: { "Content-Type": "application/json" } }
        )
      );

    try {
      const result = await backfillClerkUsers(
        { DB: store.db, CLERK_SECRET_KEY: "sk_test" },
        fetcher
      );

      expect(result).toEqual({
        status: "ok",
        synced: 101,
        pages: 2,
        total: 101,
      });
      expect(await countClerkUsers(store.db)).toBe(101);
      const [firstCall] = fetcher.mock.calls[0];
      expect(String(firstCall)).toContain("https://api.clerk.com/v1/users?");
      expect(String(firstCall)).toContain("limit=100");
      expect(String(firstCall)).toContain("offset=0");
      expect(String(fetcher.mock.calls[1][0])).toContain("offset=100");
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[0][1]).toMatchObject({
        headers: { Authorization: "Bearer sk_test" },
      });
    } finally {
      store.close();
    }
  });

  it("surfaces an upstream failure without claiming a synced total", async () => {
    const store = row();
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response("nope", { status: 502 }));
    try {
      await expect(
        backfillClerkUsers(
          { DB: store.db, CLERK_SECRET_KEY: "sk_test" },
          fetcher
        )
      ).resolves.toEqual({
        status: "error",
        synced: 0,
        pages: 0,
        total: null,
        error: "clerk responded 502",
      });
    } finally {
      store.close();
    }
  });

  it("requires a D1 binding", async () => {
    await expect(
      backfillClerkUsers({ CLERK_SECRET_KEY: "sk_test" }, vi.fn())
    ).resolves.toMatchObject({
      status: "error",
      error: "D1 binding DB not configured",
    });
  });
});

describe("syncClerkUserById", () => {
  const user = (emails: Array<[string, string]>) => ({
    id: "user_abc",
    created_at: 1_700_000_000_000,
    primary_email_address_id: "idn_1",
    email_addresses: emails.map(([email_address, status], i) => ({
      id: `idn_${i + 1}`,
      email_address,
      verification: { status },
    })),
  });

  it("stores the addresses Clerk now marks verified, and no unverified one", async () => {
    const t = makeDb();
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify(
            user([
              ["me@example.com", "verified"],
              ["Work@Example.com", "verified"],
              ["pending@example.com", "unverified"],
            ])
          )
        )
    ) as unknown as typeof fetch;
    const status = await syncClerkUserById(
      { DB: t.db as unknown as D1Database, CLERK_SECRET_KEY: "k" },
      "user_abc",
      fetcher
    );
    expect(status).toBe("ok");
    expect(String((fetcher as any).mock.calls[0][0])).toBe(
      "https://api.clerk.com/v1/users/user_abc"
    );
    const stored = t.db.db
      .prepare("SELECT email FROM clerk_verified_emails ORDER BY email")
      .all();
    expect(stored.map((r: any) => r.email)).toEqual([
      "me@example.com",
      "work@example.com",
    ]);
    t.close();
  });

  it("reports unconfigured, not_found and error without writing", async () => {
    const t = makeDb();
    const env = { DB: t.db as unknown as D1Database, CLERK_SECRET_KEY: "k" };
    expect(
      await syncClerkUserById({ DB: env.DB }, "user_abc", vi.fn() as never)
    ).toBe("unconfigured");
    expect(
      await syncClerkUserById(
        env,
        "user_abc",
        vi.fn(async () => new Response("{}", { status: 404 })) as never
      )
    ).toBe("not_found");
    expect(
      await syncClerkUserById(
        env,
        "user_def",
        vi.fn(async () => new Response("{}", { status: 500 })) as never
      )
    ).toBe("error");
    expect(await syncClerkUserById(env, "../etc", vi.fn() as never)).toBe(
      "error"
    );
    expect(
      t.db.db.prepare("SELECT COUNT(*) AS c FROM clerk_verified_emails").get()
    ).toEqual({ c: 0 });
    t.close();
  });
});

describe("syncClerkUserById hardening (#946)", () => {
  const clerkUser = (over: Record<string, unknown> = {}) => ({
    id: "user_abc",
    created_at: 1_700_000_000_000,
    updated_at: 1_700_000_100_000,
    primary_email_address_id: "idn_1",
    email_addresses: [
      {
        id: "idn_1",
        email_address: "me@example.com",
        verification: { status: "verified" },
      },
    ],
    ...over,
  });
  const respond = (body: unknown) =>
    vi.fn(
      async () => new Response(JSON.stringify(body))
    ) as unknown as typeof fetch;

  it("keeps earlier addresses and the old list when a later insert fails", async () => {
    const t = makeDb();
    await upsertClerkUser(t.db as unknown as D1Database, {
      id: "user_abc",
      email: "keep@example.com",
      verifiedEmails: ["keep@example.com"],
      createdAt: 1,
      updatedAt: 1,
    });
    t.db.db.exec(
      "INSERT INTO clerk_users (id, email, created_at, updated_at, deleted_at) VALUES ('user_live', 'x@example.com', 1, 1, NULL)"
    );
    t.db.db.exec(
      "INSERT INTO clerk_verified_emails (user_id, email) VALUES ('user_live', 'taken@example.com')"
    );
    await expect(
      upsertClerkUser(t.db as unknown as D1Database, {
        id: "user_abc",
        email: "new@example.com",
        verifiedEmails: ["new@example.com", "taken@example.com"],
        createdAt: 1,
        updatedAt: 5,
      })
    ).rejects.toThrow();
    const stored = t.db.db
      .prepare(
        "SELECT email FROM clerk_verified_emails WHERE user_id = 'user_abc'"
      )
      .all();
    expect(stored.map((r: any) => r.email)).toEqual(["keep@example.com"]);
    t.close();
  });

  it("takes an address over from a soft-deleted account in the same write", async () => {
    const t = makeDb();
    const db = t.db as unknown as D1Database;
    await upsertClerkUser(db, {
      id: "user_old",
      email: "shared@example.com",
      verifiedEmails: ["shared@example.com"],
      createdAt: 1,
      updatedAt: 1,
    });
    await markDeleted(db, "user_old", 2);
    await upsertClerkUser(db, {
      id: "user_new",
      email: "shared@example.com",
      verifiedEmails: ["shared@example.com", "second@example.com"],
      createdAt: 3,
      updatedAt: 3,
    });
    const stored = t.db.db
      .prepare(
        "SELECT user_id, email FROM clerk_verified_emails ORDER BY email"
      )
      .all();
    expect(stored.map((r: any) => [r.user_id, r.email])).toEqual([
      ["user_new", "second@example.com"],
      ["user_new", "shared@example.com"],
    ]);
    t.close();
  });

  it("does not take an address from a live account", async () => {
    const t = makeDb();
    const db = t.db as unknown as D1Database;
    await upsertClerkUser(db, {
      id: "user_live",
      email: "shared@example.com",
      verifiedEmails: ["shared@example.com"],
      createdAt: 1,
      updatedAt: 1,
    });
    await expect(
      upsertClerkUser(db, {
        id: "user_new",
        email: "shared@example.com",
        verifiedEmails: ["shared@example.com"],
        createdAt: 3,
        updatedAt: 3,
      })
    ).rejects.toThrow();
    expect(
      t.db.db.prepare("SELECT user_id FROM clerk_verified_emails").all()
    ).toEqual([{ user_id: "user_live" }]);
    t.close();
  });

  it("stamps the row with Clerk's updated_at so a delete after the read wins", async () => {
    const t = makeDb();
    const db = t.db as unknown as D1Database;
    const clerkUpdatedSec = 1_700_000_100;
    await upsertClerkUser(db, {
      id: "user_abc",
      email: "me@example.com",
      createdAt: 1,
      updatedAt: 1,
    });
    await markDeleted(db, "user_abc", clerkUpdatedSec + 50);
    const status = await syncClerkUserById(
      { DB: db, CLERK_SECRET_KEY: "k" },
      "user_abc",
      respond(clerkUser())
    );
    expect(status).toBe("ok");
    expect(
      t.db.db
        .prepare(
          "SELECT updated_at, deleted_at FROM clerk_users WHERE id = 'user_abc'"
        )
        .get()
    ).toEqual({
      updated_at: clerkUpdatedSec,
      deleted_at: clerkUpdatedSec + 50,
    });
    expect(
      t.db.db.prepare("SELECT COUNT(*) AS c FROM clerk_verified_emails").get()
    ).toEqual({ c: 0 });
    t.close();
  });

  it("throttles repeat syncs per user and skips the Clerk request", async () => {
    const t = makeDb();
    const env = { DB: t.db as unknown as D1Database, CLERK_SECRET_KEY: "k" };
    const fetcher = respond(clerkUser());
    expect(await syncClerkUserById(env, "user_abc", fetcher)).toBe("ok");
    expect(await syncClerkUserById(env, "user_abc", fetcher)).toBe("throttled");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(
      await syncClerkUserById(
        env,
        "user_other",
        respond(
          clerkUser({
            id: "user_other",
            email_addresses: [
              {
                id: "idn_1",
                email_address: "other@example.com",
                verification: { status: "verified" },
              },
            ],
          })
        )
      )
    ).toBe("ok");
    t.close();
  });

  it("does not write a sync attempt back for an erased account", async () => {
    const t = makeDb();
    const env = { DB: t.db as unknown as D1Database, CLERK_SECRET_KEY: "k" };
    t.db.db.exec(
      `INSERT INTO clerk_users (
         id, email, email_verified, created_at, updated_at, deleted_at
       ) VALUES ('user_abc', NULL, 0, 1, 1, 1)`
    );
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify(clerkUser()), { status: 200 })
    ) as unknown as typeof fetch;
    expect(await syncClerkUserById(env, "user_abc", fetcher)).toBe("not_found");
    expect(
      t.db.db
        .prepare(
          "SELECT COUNT(*) AS c FROM clerk_sync_attempts WHERE user_id = 'user_abc'"
        )
        .get()
    ).toEqual({ c: 0 });
    expect(
      t.db.db
        .prepare(
          "SELECT email, deleted_at FROM clerk_users WHERE id = 'user_abc'"
        )
        .get()
    ).toEqual({ email: null, deleted_at: 1 });
    t.close();
  });
});
