import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route } from "./read";

type Post = (args: { request: Request; context: unknown }) => Promise<Response>;

const post = (Route.options.server as unknown as { handlers: { POST: Post } })
  .handlers.POST;

const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

function beacon(
  body: Record<string, unknown> = {
    item_id: "a".repeat(64),
    kind: "open",
    channel: "web",
  }
): Request {
  return new Request("https://aidr.today/api/read", {
    method: "POST",
    headers: { "User-Agent": BROWSER, "Content-Type": "text/plain" },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/read", () => {
  it("answers 204 when D1 throws, e.g. before migration 0065 (defect: a counter error reaches readers)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const DB = {
      prepare: () => ({
        bind: () => ({
          first: async () => ({ 1: 1 }),
          run: async () => {
            throw new Error("D1_ERROR: no such table: item_reads");
          },
        }),
      }),
    };
    const res = await post({ request: beacon(), context: { env: { DB } } });
    expect(res.status).toBe(204);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(error).toHaveBeenCalledOnce();
  });

  it("answers 204 and counts nothing when the rate limiter throws (defect: a limiter outage counts every beacon unlimited)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const raw = new DatabaseSync(":memory:");
    raw.exec("CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT)");
    raw.exec(
      readFileSync(
        new URL("../../../migrations/0065_item_reads.sql", import.meta.url),
        "utf8"
      )
    );
    raw
      .prepare("INSERT INTO items VALUES (?, 'published')")
      .run("a".repeat(64));
    const DB = {
      prepare: (sql: string) => ({
        bind: (...args: never[]) => ({
          first: async () => raw.prepare(sql).get(...args) ?? null,
          run: async () => ({
            meta: { changes: Number(raw.prepare(sql).run(...args).changes) },
          }),
        }),
      }),
    };
    const READ_LIMITER = {
      limit: async () => {
        throw new Error("rate limiter unavailable");
      },
    };
    const request = beacon();
    request.headers.set("CF-Connecting-IP", "198.51.100.7");
    const res = await post({ request, context: { env: { DB, READ_LIMITER } } });
    expect(res.status).toBe(204);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM item_reads").get()).toEqual({
      n: 0,
    });
  });

  it("counts every page a reader opens in the same minute", async () => {
    const { raw, DB } = localDb();
    const keys: string[] = [];
    const READ_LIMITER = {
      limit: async () => {
        throw new Error("the one-a-minute story limit must not see a page");
      },
    };
    const PAGE_LIMITER = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: true };
      },
    };
    for (const path of ["/story/a", "/story/b", "/story/c"]) {
      const request = beacon({ path, signal: "act" });
      request.headers.set("CF-Connecting-IP", "198.51.100.7");
      const res = await post({
        request,
        context: { env: { DB, READ_LIMITER, PAGE_LIMITER } },
      });
      expect(res.status).toBe(204);
    }
    expect(keys).toEqual(Array(3).fill("198.51.100.7"));
    expect(
      raw.prepare("SELECT human, unsure FROM page_views").all()
    ).toMatchObject([{ human: 3, unsure: 0 }]);
  });

  function localDb() {
    const raw = new DatabaseSync(":memory:");
    raw.exec("CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT)");
    raw.exec(
      readFileSync(
        new URL("../../../migrations/0065_item_reads.sql", import.meta.url),
        "utf8"
      )
    );
    raw.exec(
      readFileSync(
        new URL("../../../migrations/0123_item_opens.sql", import.meta.url),
        "utf8"
      )
    );
    raw
      .prepare("INSERT INTO items VALUES (?, 'published')")
      .run("a".repeat(64));
    const DB = {
      prepare: (sql: string) => ({
        bind: (...args: never[]) => ({
          first: async () => raw.prepare(sql).get(...args) ?? null,
          run: async () => ({
            meta: { changes: Number(raw.prepare(sql).run(...args).changes) },
          }),
        }),
      }),
      async batch(statements: Array<{ run: () => Promise<unknown> }>) {
        const results: unknown[] = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      },
    };
    return { raw, DB };
  }

  function postBeacon(
    DB: unknown,
    headers: Record<string, string>,
    body: Record<string, unknown>
  ) {
    return post({
      request: new Request("https://aidr.today/api/read", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
      context: { env: { DB } },
    });
  }

  it("counts a chrome-extension open and adds no CORS header", async () => {
    const { raw, DB } = localDb();
    const res = await postBeacon(
      DB,
      {
        "User-Agent": BROWSER,
        "Content-Type": "text/plain",
        Origin: `chrome-extension://${"abcdefghijklmnop".repeat(2)}`,
        "Sec-Fetch-Site": "cross-site",
      },
      { item_id: "a".repeat(64), kind: "open", channel: "extension" }
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(raw.prepare("SELECT channel, count FROM item_reads").all()).toEqual([
      { channel: "extension", count: 1 },
    ]);
  });

  it("still drops a cross-site beacon from a website, including one that claims the extension channel", async () => {
    const { raw, DB } = localDb();
    const res = await postBeacon(
      DB,
      {
        "User-Agent": BROWSER,
        Origin: "https://evil.example",
        "Sec-Fetch-Site": "cross-site",
      },
      { item_id: "a".repeat(64), kind: "open", channel: "extension" }
    );
    expect(res.status).toBe(204);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM item_reads").get()).toEqual({
      n: 0,
    });
  });

  it("counts an ios open from the app user agent and drops a bot that sends the same channel", async () => {
    const { raw, DB } = localDb();
    const body = { item_id: "a".repeat(64), kind: "open", channel: "ios" };
    const counted = await postBeacon(
      DB,
      { "User-Agent": "AIDR-iOS/0.1.0 (build 12; iOS 26.5)" },
      body
    );
    const bot = await postBeacon(
      DB,
      { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
      body
    );
    expect(counted.status).toBe(204);
    expect(bot.status).toBe(204);
    expect(raw.prepare("SELECT channel, count FROM item_reads").all()).toEqual([
      { channel: "ios", count: 1 },
    ]);
  });

  it("answers a bad body with 400 invalid_read", async () => {
    const res = await post({
      request: new Request("https://aidr.today/api/read", {
        method: "POST",
        headers: { "User-Agent": BROWSER },
        body: "{",
      }),
      context: { env: { DB: {} } },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_read" });
  });
});
