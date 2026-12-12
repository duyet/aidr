import { beforeAll, describe, expect, it } from "vitest";
import {
  type ApnsConfig,
  apnsConfig,
  apnsJwt,
  clearApnsJwt,
  MAX_PAYLOAD_BYTES,
  paperPush,
  refreshPush,
  sendToDevice,
  trendingPush,
} from "../push/apns.js";
import type { Env } from "../types.js";
import { apnsVars, deviceToken } from "./push-harness.js";

let config: ApnsConfig;
let publicKey: CryptoKey;

beforeAll(async () => {
  const made = await apnsVars();
  publicKey = made.publicKey;
  config = apnsConfig(made.vars as unknown as Env) as ApnsConfig;
});

const decode = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

describe("apnsJwt", () => {
  it("is an ES256 token Apple can verify, reused for 40 minutes", async () => {
    clearApnsJwt();
    const now = 1_800_000_000_000;
    const jwt = await apnsJwt(config, now);
    const [header, claims, signature] = jwt.split(".") as [
      string,
      string,
      string,
    ];
    expect(decode(header)).toEqual({ alg: "ES256", kid: config.keyId });
    expect(decode(claims)).toEqual({ iss: config.teamId, iat: now / 1000 });
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        Buffer.from(signature, "base64url"),
        new TextEncoder().encode(`${header}.${claims}`)
      )
    ).toBe(true);
    expect(await apnsJwt(config, now + 39 * 60_000)).toBe(jwt);
    expect(await apnsJwt(config, now + 41 * 60_000)).not.toBe(jwt);
  });

  it("names every missing setting", () => {
    expect(apnsConfig({} as Env)).toEqual({
      missing: ["APNS_KEY_P8", "APNS_KEY_ID", "APNS_TEAM_ID", "APNS_TOPIC"],
    });
  });
});

describe("payloads", () => {
  const id = "abcdef0123456789";

  it.each([
    ["en", "🔥 Trending"],
    ["vi", "🔥 Đang nổi"],
  ] as const)("builds the %s banner the app shows locally", (lang, title) => {
    const push = trendingPush(
      { id, title: "Head &amp; line", summary: "A **short** <b>summary</b>." },
      lang
    );
    expect(push?.payload).toEqual({
      aps: {
        alert: {
          title,
          subtitle: "Head & line",
          body: "A short summary.",
        },
        "thread-id": "aidr.trending",
        sound: "default",
        "interruption-level": "active",
        "relevance-score": 0.7,
      },
      storyId: id,
      kind: "trending",
    });
    expect(push?.collapseId).toBe("trending-abcdef01");
  });

  it("uses the headline as the body when there is no summary", () => {
    const push = trendingPush({ id, title: "Head", summary: null }, "en");
    expect(push?.payload).toMatchObject({
      aps: { alert: { title: "🔥 Trending", body: "Head" } },
    });
    expect(JSON.stringify(push?.payload)).not.toContain("subtitle");
  });

  it("sends nothing without a headline", () => {
    expect(trendingPush({ id, title: " ", summary: "x" }, "vi")).toBeNull();
  });

  it("keeps a long Vietnamese summary under the APNs size limit", () => {
    const push = trendingPush(
      { id, title: "Đề".repeat(400), summary: "ệ".repeat(9000) },
      "vi"
    );
    expect(
      Buffer.byteLength(JSON.stringify(push?.payload))
    ).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
  });

  it("wakes the app silently for a refresh", () => {
    expect(refreshPush()).toMatchObject({
      payload: { aps: { "content-available": 1 }, kind: "refresh" },
      type: "background",
      priority: "5",
    });
    expect(Object.keys(refreshPush().payload.aps as object)).toEqual([
      "content-available",
    ]);
  });
});

describe("sendToDevice", () => {
  const send = (status: number, reason?: string) =>
    sendToDevice(
      config,
      { token: deviceToken(1), env: "sandbox" },
      refreshPush(),
      async () =>
        new Response(reason ? JSON.stringify({ reason }) : null, { status })
    );

  it.each([
    [200, undefined, "sent"],
    [410, "Unregistered", "disable"],
    [400, "BadDeviceToken", "disable"],
    [400, "DeviceTokenNotForTopic", "disable"],
    [400, "PayloadTooLarge", "failed"],
    [403, "ExpiredProviderToken", "auth_error"],
    [403, "InvalidProviderToken", "auth_error"],
    [429, "TooManyRequests", "retry"],
    [503, "Shutdown", "retry"],
  ])("maps %i %s to %s", async (status, reason, outcome) => {
    expect((await send(status, reason)).outcome).toBe(outcome);
  });

  it("sends the background headers to the device's environment", async () => {
    let seen: { url: string; headers: Record<string, string> } | undefined;
    await sendToDevice(
      config,
      { token: deviceToken(1), env: "sandbox" },
      refreshPush(),
      async (url, init) => {
        seen = { url, headers: init.headers as Record<string, string> };
        return new Response(null, { status: 200 });
      },
      1_800_000_000_000
    );
    expect(seen?.url).toBe(
      `https://api.sandbox.push.apple.com/3/device/${deviceToken(1)}`
    );
    expect(seen?.headers).toMatchObject({
      "apns-topic": "oneni.aidr.app",
      "apns-push-type": "background",
      "apns-priority": "5",
      "apns-expiration": String(1_800_000_000 + 3600),
    });
  });

  it("retries a thrown fetch and never repeats the token in the reason", async () => {
    const result = await sendToDevice(
      config,
      { token: deviceToken(1), env: "production" },
      refreshPush(),
      async (url) => {
        throw new Error(`connect failed: ${url}`);
      }
    );
    expect(result.outcome).toBe("retry");
    expect(result.reason).not.toContain(deviceToken(1));
  });
});

describe("paperPush", () => {
  const paper = { date: "2027-01-15", title: "A paper", tldr: "One line." };

  it("is an alert in the reader's language with the date to open", () => {
    const push = paperPush(paper, "vi");
    expect(push).toMatchObject({
      type: "alert",
      priority: "10",
      collapseId: "paper-2027-01-15",
    });
    expect(push?.payload).toMatchObject({
      kind: "paper",
      date: "2027-01-15",
      aps: {
        alert: {
          title: "Paper trong ngày",
          subtitle: "A paper",
          body: "One line.",
        },
        "thread-id": "aidr.paper",
      },
    });
  });

  it("is null without a title or a one-liner, so nothing is made up", () => {
    expect(paperPush({ ...paper, tldr: " " }, "en")).toBeNull();
    expect(paperPush({ ...paper, title: "" }, "en")).toBeNull();
  });
});
