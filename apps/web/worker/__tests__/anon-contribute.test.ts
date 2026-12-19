import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "../../src/routes/api/contribute.js";
import { submitContribution } from "../contributions.js";

const verify = vi.hoisted(() => vi.fn());
vi.mock("../admin/clerk.js", () => ({
  verifyClerkToken: verify,
}));

type Handler = (args: {
  request: Request;
  context: unknown;
}) => Promise<Response>;

const post = (
  Route.options.server as unknown as { handlers: { POST: Handler } }
).handlers.POST;

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

const ANON = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const CLERK = "user_clerk_1";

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
}

function freshDb(): { raw: DatabaseSync; d1: D1Database } {
  const raw = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrationsDir).sort()) {
    if (file.endsWith(".sql")) {
      raw.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
    }
  }
  return { raw, d1: new SqliteD1(raw) as unknown as D1Database };
}

type Row = {
  url: string;
  user_id: string | null;
  anonymous_id: string | null;
};

function rows(raw: DatabaseSync): Row[] {
  return raw
    .prepare("SELECT url, user_id, anonymous_id FROM submissions ORDER BY url")
    .all() as Row[];
}

function call(
  db: D1Database,
  body: unknown,
  headers: Record<string, string> = {}
) {
  return post({
    request: new Request("https://aidr.today/api/contribute", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    context: { env: { DB: db } },
  });
}

describe("anonymous contributions", () => {
  beforeEach(() => {
    verify.mockReset();
  });

  it("stores a URL with an anonymous id and no Clerk user", async () => {
    const { raw, d1 } = freshDb();
    const result = await submitContribution(d1, {
      url: "https://example.com/ai-story",
      anonymousId: ANON.toUpperCase(),
    });
    expect(result.ok).toBe(true);
    expect(rows(raw)).toEqual([
      {
        url: "https://example.com/ai-story",
        user_id: null,
        anonymous_id: ANON,
      },
    ]);
  });

  it("keeps the page title the sharing app read", async () => {
    const { raw, d1 } = freshDb();
    const response = await call(d1, {
      url: "https://example.com/ai-story",
      title: "A model that reads",
      anonymous_id: ANON,
    });
    expect(response.status).toBe(200);
    const row = raw
      .prepare("SELECT title FROM submissions WHERE url = ?")
      .get("https://example.com/ai-story") as { title: string };
    expect(row.title).toBe("A model that reads");
  });

  it("drops a share-sheet title that is too short and keeps the link", async () => {
    const { raw, d1 } = freshDb();
    const response = await call(d1, {
      url: "https://example.com/ai-story",
      title: "AI",
      anonymous_id: ANON,
    });
    expect(response.status).toBe(200);
    const row = raw
      .prepare("SELECT title FROM submissions WHERE url = ?")
      .get("https://example.com/ai-story") as { title: string };
    expect(row.title).toBe("example.com: ai story");
  });

  it("rejects a non-URL before writing a row", async () => {
    const { raw, d1 } = freshDb();
    const junk = await submitContribution(d1, {
      url: "not a url",
      anonymousId: ANON,
    });
    const script = await submitContribution(d1, {
      url: "javascript:alert(1)",
      anonymousId: ANON,
    });
    expect(junk).toEqual({ ok: false, error: "invalid_url" });
    expect(script).toEqual({ ok: false, error: "invalid_url" });
    expect(rows(raw)).toEqual([]);

    const response = await call(d1, {
      url: "ftp://example.com/file",
      anonymous_id: ANON,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_url" });
    expect(rows(raw)).toEqual([]);
  });

  it("links earlier anonymous rows when the same id arrives with a Clerk user", async () => {
    const { raw, d1 } = freshDb();
    const first = await call(d1, {
      url: "https://example.com/one",
      anonymous_id: ANON,
    });
    const second = await call(d1, {
      url: "https://example.com/two",
      anonymous_id: ANON,
    });
    const stranger = await call(d1, {
      url: "https://example.com/other",
      anonymous_id: OTHER,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(stranger.status).toBe(200);
    raw
      .prepare("UPDATE submissions SET user_id = ? WHERE url = ?")
      .run("user_other", "https://example.com/two");

    verify.mockResolvedValue({
      sub: CLERK,
      iss: "https://clerk",
      exp: 9_999_999_999,
    });
    const bearer = ["Bear", "er session"].join("");
    const signedIn = await call(
      d1,
      { url: "https://example.com/three", anonymous_id: ANON },
      { Authorization: bearer }
    );
    expect(signedIn.status).toBe(200);
    expect(rows(raw)).toEqual([
      {
        url: "https://example.com/one",
        user_id: CLERK,
        anonymous_id: ANON,
      },
      {
        url: "https://example.com/other",
        user_id: null,
        anonymous_id: OTHER,
      },
      {
        url: "https://example.com/three",
        user_id: CLERK,
        anonymous_id: ANON,
      },
      {
        url: "https://example.com/two",
        user_id: "user_other",
        anonymous_id: ANON,
      },
    ]);
  });
});
