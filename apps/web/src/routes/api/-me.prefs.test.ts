import { beforeEach, describe, expect, it, vi } from "vitest";
import { pushDb } from "../../../worker/__tests__/push-harness.js";
import { verifyClerkToken } from "../../../worker/admin/clerk.js";
import {
  USER_PREFS_FUTURE_SKEW_MS,
  USER_PREFS_MAX_BODY_CHARS,
  USER_PREFS_MAX_FIELDS,
} from "../../../worker/user-prefs.js";
import { Route } from "./me.prefs";

vi.mock("../../../worker/admin/clerk.js", () => ({
  verifyClerkToken: vi.fn(),
}));

type Handler = (args: {
  request: Request;
  context: unknown;
}) => Promise<Response>;

const handlers = (
  Route.options.server as unknown as {
    handlers: { GET: Handler; PUT: Handler };
  }
).handlers;

// A bearer value assembled at runtime; the mocked verifier maps it to a user.
const tokenFor = (user: string) => ["tok", user].join("-");

function call(
  method: "GET" | "PUT",
  env: Record<string, unknown>,
  options: {
    user?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.user) headers.Authorization = `Bearer ${tokenFor(options.user)}`;
  return handlers[method]({
    request: new Request("https://aidr.today/api/me/prefs", {
      method,
      headers,
      body:
        options.body === undefined
          ? undefined
          : typeof options.body === "string"
            ? options.body
            : JSON.stringify(options.body),
    }),
    context: { env },
  });
}

const doc = (fields: Record<string, { v: unknown; t: number }>) => ({
  schemaVersion: 1,
  fields,
});

beforeEach(() => {
  vi.mocked(verifyClerkToken).mockClear();
  vi.mocked(verifyClerkToken).mockImplementation(async (token: string) => {
    const user = token.startsWith("tok-") ? token.slice(4) : null;
    return user
      ? { sub: user, iss: "https://aidr.today/__clerk", exp: 0 }
      : null;
  });
});

describe("/api/me/prefs", () => {
  it("answers 401 without a valid Clerk session and reads nothing", async () => {
    const { DB } = pushDb();
    expect((await call("GET", { DB })).status).toBe(401);
    const forged = await call(
      "GET",
      { DB },
      { headers: { Authorization: "Bearer nope" } }
    );
    expect(forged.status).toBe(401);
  });

  it("creates with If-None-Match, then reads it back with its ETag", async () => {
    const { DB } = pushDb();
    expect((await call("GET", { DB }, { user: "user_a" })).status).toBe(404);
    const body = doc({ appearance: { v: "dark", t: 1000 } });
    const created = await call(
      "PUT",
      { DB },
      {
        user: "user_a",
        headers: { "If-None-Match": "*" },
        body,
      }
    );
    expect(created.status).toBe(200);
    expect(created.headers.get("ETag")).toBe('"1"');
    expect(created.headers.get("Cache-Control")).toBe("no-store");

    const read = await call("GET", { DB }, { user: "user_a" });
    expect(read.status).toBe(200);
    expect(read.headers.get("ETag")).toBe('"1"');
    expect(await read.json()).toMatchObject(body);
  });

  it("keeps each account's row apart", async () => {
    const { DB } = pushDb();
    await call(
      "PUT",
      { DB },
      {
        user: "user_a",
        headers: { "If-None-Match": "*" },
        body: doc({ accent: { v: "rose", t: 1 } }),
      }
    );
    expect((await call("GET", { DB }, { user: "user_b" })).status).toBe(404);
  });

  // Two phones must never overwrite each other blind: a write names the
  // revision it merged from, and a stale one gets the current document back.
  it("refuses a stale revision with 412 and the current document", async () => {
    const { DB } = pushDb();
    const first = doc({ layout: { v: "compact", t: 10 } });
    await call(
      "PUT",
      { DB },
      { user: "user_a", headers: { "If-None-Match": "*" }, body: first }
    );
    const phoneA = await call(
      "PUT",
      { DB },
      {
        user: "user_a",
        headers: { "If-Match": '"1"' },
        body: doc({ layout: { v: "newspaper", t: 20 } }),
      }
    );
    expect(phoneA.headers.get("ETag")).toBe('"2"');

    const phoneB = await call(
      "PUT",
      { DB },
      {
        user: "user_a",
        headers: { "If-Match": '"1"' },
        body: doc({ layout: { v: "comfortable", t: 15 } }),
      }
    );
    expect(phoneB.status).toBe(412);
    expect(phoneB.headers.get("ETag")).toBe('"2"');
    const conflict = (await phoneB.json()) as { current: { fields: unknown } };
    expect(conflict.current.fields).toEqual({
      layout: { v: "newspaper", t: 20 },
    });

    // A second create is a conflict too, never a silent replace.
    const again = await call(
      "PUT",
      { DB },
      {
        user: "user_a",
        headers: { "If-None-Match": "*" },
        body: first,
      }
    );
    expect(again.status).toBe(412);
  });

  it("asks for a precondition before any write", async () => {
    const { DB } = pushDb();
    const res = await call("PUT", { DB }, { user: "user_a", body: doc({}) });
    expect(res.status).toBe(428);
  });

  it("refuses a body over the size cap or with a bad shape", async () => {
    const { DB } = pushDb();
    const put = (body: unknown) =>
      call(
        "PUT",
        { DB },
        { user: "user_a", headers: { "If-None-Match": "*" }, body }
      );
    const big = doc({ x: { v: "a".repeat(USER_PREFS_MAX_BODY_CHARS), t: 1 } });
    expect((await put(big)).status).toBe(413);
    expect((await put("{nope")).status).toBe(400);
    const cases: [unknown, string][] = [
      [{ schemaVersion: 2, fields: {} }, "unsupported_schema"],
      [{ schemaVersion: 1, fields: [] }, "invalid_fields"],
      [doc({ "bad name": { v: 1, t: 1 } }), "invalid_field_name"],
      [{ schemaVersion: 1, fields: { a: { t: 1 } } }, "invalid_field"],
      [doc({ a: { v: 1, t: -1 } }), "invalid_field_time"],
      [
        doc(
          Object.fromEntries(
            Array.from({ length: USER_PREFS_MAX_FIELDS + 1 }, (_, i) => [
              `f${i}`,
              { v: 1, t: 1 },
            ])
          )
        ),
        "too_many_fields",
      ],
    ];
    for (const [body, error] of cases) {
      const res = await put(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error });
    }
  });

  // A phone whose clock runs ahead would otherwise win that field for ever.
  it("clamps a field stamp from the future to the server's now", async () => {
    const { DB } = pushDb();
    const now = Date.now();
    await call(
      "PUT",
      { DB },
      {
        user: "user_a",
        headers: { "If-None-Match": "*" },
        body: doc({
          accent: { v: "blue", t: now + USER_PREFS_FUTURE_SKEW_MS * 10 },
        }),
      }
    );
    const read = (await (
      await call("GET", { DB }, { user: "user_a" })
    ).json()) as {
      fields: { accent: { t: number } };
    };
    expect(read.fields.accent.t).toBeLessThanOrEqual(Date.now());
  });

  // The app deletes the account itself; a debounced push can still arrive
  // inside the session token's minute and must not bring the row back.
  it("refuses a write for an account Clerk has deleted", async () => {
    const { DB, sqlite } = pushDb();
    sqlite
      .prepare(
        "INSERT INTO clerk_users (id, email, created_at, updated_at, deleted_at) VALUES (?, NULL, 1, 2, 2)"
      )
      .run("user_gone");
    const res = await call(
      "PUT",
      { DB },
      {
        user: "user_gone",
        headers: { "If-None-Match": "*" },
        body: doc({}),
      }
    );
    expect(res.status).toBe(410);
    expect(
      sqlite.prepare("SELECT COUNT(*) AS n FROM user_prefs").get()
    ).toEqual({ n: 0 });
  });

  it("answers 429 before checking the token when the limiter says so", async () => {
    const { DB } = pushDb();
    const limited = await call(
      "GET",
      {
        DB,
        PREFS_LIMITER: { limit: async () => ({ success: false }) },
      },
      { user: "user_a" }
    );
    expect(limited.status).toBe(429);
    expect(verifyClerkToken).not.toHaveBeenCalledWith(
      tokenFor("user_a"),
      expect.anything()
    );
  });
});
