import { describe, expect, it, vi } from "vitest";
import {
  captureUrl,
  decideIosEvents,
  MAX_BODY_BYTES,
  MAX_EVENTS,
  parseIosBatch,
} from "../ios-events";

// Built from parts: no-secret-literals.test.ts rejects a token-shaped literal.
const TOKEN = ["phc", "fixture", "token"].join("_");
const HOST = "https://ph.example.test";
const ID = "3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f";
const NOW = new Date("2026-12-07T10:00:00Z");
const IOS = { "X-AIDR-Client": "ios/0.1.0+12" };

const batch = (events: unknown[], id: unknown = ID) =>
  JSON.stringify({ id, events });

function input(over: Partial<Parameters<typeof decideIosEvents>[0]> = {}) {
  const fetcher = vi.fn(async () => new Response(null, { status: 200 }));
  return {
    fetcher,
    args: {
      headers: new Headers(IOS),
      body: batch([{ name: "read_original" }]),
      ip: "198.51.100.7",
      limiter: undefined,
      token: TOKEN,
      host: HOST,
      now: NOW,
      fetcher: fetcher as unknown as typeof fetch,
      ...over,
    },
  };
}

describe("parseIosBatch", () => {
  it("drops an unknown event, keeps the known ones (defect: a typo or an injected name reaches PostHog)", () => {
    const out = parseIosBatch(
      batch([{ name: "page_view" }, { name: "like", params: { dir: "up" } }]),
      "0.1.0+12",
      NOW
    );
    expect(out?.map((e) => e.event)).toEqual(["like"]);
  });

  it("drops params outside the row and a value outside its enum (defect: free text leaves the phone)", () => {
    const out = parseIosBatch(
      batch([
        {
          name: "share",
          params: { kind: "link", title: "A secret headline", item_id: "abc" },
        },
      ]),
      "0.1.0",
      NOW
    );
    expect(Object.keys(out?.[0].properties ?? {}).sort()).toEqual(
      [
        "$geoip_disable",
        "$process_person_profile",
        "app_version",
        "kind",
        "platform",
      ].sort()
    );
  });

  it("drops an event whose required param fails its enum, instead of forwarding it half empty", () => {
    const out = parseIosBatch(
      batch([
        { name: "share", params: { kind: "https://example.com/story" } },
        { name: "share" },
      ]),
      "0.1.0",
      NOW
    );
    expect(out).toEqual([]);
  });

  it("tags platform ios and the app version, and keeps profiles and GeoIP off", () => {
    const [event] = parseIosBatch(
      batch([{ name: "app_open", params: { surface: "cold" } }]),
      "0.1.0+12",
      NOW
    ) ?? [null];
    expect(event?.distinct_id).toBe(ID);
    expect(event?.timestamp).toBe(NOW.toISOString());
    expect(event?.properties).toMatchObject({
      platform: "ios",
      app_version: "0.1.0+12",
      $process_person_profile: false,
      $geoip_disable: true,
      surface: "cold",
    });
  });

  it("refuses an id that is not a UUID, since it would be a free-text field", () => {
    expect(
      parseIosBatch(
        batch([{ name: "read_original" }], "me@example.com"),
        "1.0",
        NOW
      )
    ).toBeNull();
    expect(parseIosBatch("not json", "1.0", NOW)).toBeNull();
  });

  it("ignores a client-supplied time", () => {
    const [event] =
      parseIosBatch(
        batch([{ name: "read_original", timestamp: "1999-01-01T00:00:00Z" }]),
        "1.0",
        NOW
      ) ?? [];
    expect(event?.timestamp).toBe(NOW.toISOString());
  });

  it("reads at most 20 events", () => {
    const events = Array.from({ length: 30 }, () => ({
      name: "open_aidr_page",
    }));
    expect(parseIosBatch(batch(events), "1.0", NOW)).toHaveLength(MAX_EVENTS);
  });
});

describe("decideIosEvents", () => {
  it("forwards one batch to PostHog's capture API with only a content type (defect: inbound headers or the client IP are forwarded)", async () => {
    const { args, fetcher } = input({
      headers: new Headers({ ...IOS, "CF-Connecting-IP": "198.51.100.7" }),
    });
    const res = await decideIosEvents(args);
    await res.forward;
    expect(res.status).toBe(204);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${HOST}/batch/`);
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    const sent = JSON.parse(String(init.body));
    expect(sent.api_key).toBe(TOKEN);
    expect(JSON.stringify(sent)).not.toContain("198.51.100.7");
  });

  it("ignores every client but the iOS app (defect: a script posts fake app events)", async () => {
    for (const headers of [
      new Headers(),
      new Headers({ "X-AIDR-Client": "extension/1.0" }),
      new Headers({ "X-AIDR-Client": "android/1.0" }),
      new Headers({ "User-Agent": "Mozilla/5.0" }),
    ]) {
      const { args, fetcher } = input({ headers });
      const res = await decideIosEvents(args);
      expect(res).toEqual({ status: 204 });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it("accepts and drops when the token or host is unset or the host is not https", async () => {
    for (const over of [
      { token: undefined },
      { token: "" },
      { host: undefined },
      { host: "http://ph.example.test" },
    ]) {
      const { args, fetcher } = input(over);
      expect(await decideIosEvents(args)).toEqual({ status: 204 });
      expect(fetcher).not.toHaveBeenCalled();
    }
  });

  it("refuses a body over 4 KB, measured in bytes", async () => {
    const wide = "é".repeat(MAX_BODY_BYTES / 2 + 1);
    expect(wide.length).toBeLessThan(MAX_BODY_BYTES);
    const { args, fetcher } = input({ body: wide });
    expect((await decideIosEvents(args)).status).toBe(413);
    const declared = input({
      headers: new Headers({ ...IOS, "Content-Length": "999999" }),
    });
    expect((await decideIosEvents(declared.args)).status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("answers 400 to a malformed batch and 204 to one with nothing allowed", async () => {
    expect((await decideIosEvents(input({ body: "{" }).args)).status).toBe(400);
    const none = input({ body: batch([{ name: "nope" }]) });
    expect(await decideIosEvents(none.args)).toEqual({ status: 204 });
    expect(none.fetcher).not.toHaveBeenCalled();
  });

  it("drops a batch over the rate limit, and one with no IP when a limiter exists", async () => {
    const denied = { limit: async () => ({ success: false }) } as RateLimit;
    const a = input({ limiter: denied });
    expect(await decideIosEvents(a.args)).toEqual({ status: 204 });
    expect(a.fetcher).not.toHaveBeenCalled();
    const allowed = { limit: async () => ({ success: true }) } as RateLimit;
    const b = input({ limiter: allowed, ip: null });
    expect(await decideIosEvents(b.args)).toEqual({ status: 204 });
    expect(b.fetcher).not.toHaveBeenCalled();
  });

  it("never throws into the request when PostHog fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { args } = input({
      fetcher: (async () => {
        throw new Error("down");
      }) as unknown as typeof fetch,
    });
    const res = await decideIosEvents(args);
    await expect(res.forward).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("captureUrl", () => {
  it("builds the batch endpoint from an https host only", () => {
    expect(captureUrl("https://us.i.posthog.com/")).toBe(
      "https://us.i.posthog.com/batch/"
    );
    expect(captureUrl("ftp://x")).toBeNull();
    expect(captureUrl(undefined)).toBeNull();
  });
});
