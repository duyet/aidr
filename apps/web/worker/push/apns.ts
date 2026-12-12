/**
 * APNs: the provider token, the two payloads and one send. The transport is a
 * parameter so tests, or a relay if a Worker's `fetch` cannot speak HTTP/2 to
 * Apple (docs/decisions/apns-transport.md), can replace `fetch`.
 */
import { decodeHtmlEntitiesOnce } from "../../src/lib/plain-text.js";
import type { Lang } from "../../src/lib/types.js";
import { stripEmbeddedChrome } from "../translation-terms.js";
import type { Env } from "../types.js";
import { type ApnsEnvironment, pushEnabled } from "./devices.js";

export interface ApnsConfig {
  keyP8: string;
  keyId: string;
  teamId: string;
  topic: string;
}

const CONFIG_KEYS = [
  "APNS_KEY_P8",
  "APNS_KEY_ID",
  "APNS_TEAM_ID",
  "APNS_TOPIC",
] as const;

export function apnsConfig(env: Env): ApnsConfig | { missing: string[] } {
  const missing = CONFIG_KEYS.filter((key) => !env[key]?.trim());
  if (missing.length > 0) return { missing };
  return {
    keyP8: env.APNS_KEY_P8 as string,
    keyId: (env.APNS_KEY_ID as string).trim(),
    teamId: (env.APNS_TEAM_ID as string).trim(),
    topic: (env.APNS_TOPIC as string).trim(),
  };
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function encodeJson(value: unknown): string {
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  // A secret pasted on one line keeps its newlines as a literal backslash-n.
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----[A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
}

/** Apple refuses a token refreshed more often than every 20 minutes and one
 *  older than 60. */
const JWT_TTL_MS = 40 * 60_000;
let cachedJwt: { token: string; at: number; key: string } | null = null;

export function clearApnsJwt(): void {
  cachedJwt = null;
}

export async function apnsJwt(
  config: ApnsConfig,
  nowMs: number
): Promise<string> {
  const key = `${config.teamId}:${config.keyId}:${config.keyP8.length}`;
  if (cachedJwt?.key === key && nowMs - cachedJwt.at < JWT_TTL_MS) {
    return cachedJwt.token;
  }
  const signingKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(config.keyP8),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const unsigned = `${encodeJson({ alg: "ES256", kid: config.keyId })}.${encodeJson(
    { iss: config.teamId, iat: Math.floor(nowMs / 1000) }
  )}`;
  // WebCrypto returns the raw r||s signature JWS expects.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    new TextEncoder().encode(unsigned)
  );
  const token = `${unsigned}.${base64url(new Uint8Array(signature))}`;
  cachedJwt = { token, at: nowMs, key };
  return token;
}

/** Whether a push can really leave: switched on, queue bound, key set. The
 *  app drops its local banner only when this is true. */
export function pushReady(env: Env): boolean {
  return (
    pushEnabled(env) &&
    Boolean(env.PUSH_QUEUE) &&
    !("missing" in apnsConfig(env))
  );
}

export interface PushNotification {
  payload: Record<string, unknown>;
  type: "alert" | "background";
  /** APNs refuses 10 for a background push. */
  priority: "10" | "5";
  ttlSec: number;
  collapseId: string;
}

const TRENDING_TTL_SEC = 6 * 60 * 60;
const REFRESH_TTL_SEC = 60 * 60;
/** APNs refuses a larger payload. */
export const MAX_PAYLOAD_BYTES = 4096;
const MAX_HEADLINE_CHARS = 300;

const TRENDING_TITLE: Record<Lang, string> = {
  en: "🔥 Trending",
  vi: "🔥 Đang nổi",
};

function plain(text: string): string {
  return stripEmbeddedChrome(
    decodeHtmlEntitiesOnce(text)
      .replace(/<[^>]+>/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*|__|`/g, "")
  )
    .replace(/\s+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .trim();
}

function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

function payloadBytes(payload: unknown): number {
  return new TextEncoder().encode(JSON.stringify(payload)).length;
}

/** `title` and `summary` are already the copy for `lang` (`channelCopy`); null
 *  when there is no headline, so one language never stands in for the other.
 *  The shape matches the app's local trending banner (`NotifyContent`). */
export function trendingPush(
  story: { id: string; title: string; summary: string | null },
  lang: Lang
): PushNotification | null {
  const headline = clip(plain(story.title), MAX_HEADLINE_CHARS);
  if (!headline) return null;
  const summary = plain(story.summary ?? "");
  const build = (body: string) => ({
    aps: {
      alert: {
        title: TRENDING_TITLE[lang],
        ...(body ? { subtitle: headline, body } : { body: headline }),
      },
      "thread-id": "aidr.trending",
      sound: "default",
      "interruption-level": "active",
      "relevance-score": 0.7,
    },
    storyId: story.id,
    kind: "trending",
  });
  let length = [...summary].length;
  let payload = build(summary);
  while (payloadBytes(payload) > MAX_PAYLOAD_BYTES && length > 1) {
    length = Math.floor(length * 0.8);
    payload = build(clip(summary, length));
  }
  return {
    payload,
    type: "alert",
    priority: "10",
    ttlSec: TRENDING_TTL_SEC,
    collapseId: `trending-${story.id.slice(0, 8)}`,
  };
}

const PAPER_TTL_SEC = 12 * 60 * 60;
const PAPER_TITLE: Record<Lang, string> = {
  en: "Paper of the day",
  vi: "Paper trong ngày",
};

/** `title` and `tldr` are already the copy for `lang`; null when either is
 *  missing, so one language never stands in for the other. */
export function paperPush(
  paper: { date: string; title: string; tldr: string },
  lang: Lang
): PushNotification | null {
  const headline = clip(plain(paper.title), MAX_HEADLINE_CHARS);
  const tldr = clip(plain(paper.tldr), MAX_HEADLINE_CHARS);
  if (!headline || !tldr) return null;
  return {
    payload: {
      aps: {
        alert: { title: PAPER_TITLE[lang], subtitle: headline, body: tldr },
        "thread-id": "aidr.paper",
        sound: "default",
        "interruption-level": "active",
        "relevance-score": 0.5,
      },
      kind: "paper",
      date: paper.date,
    },
    type: "alert",
    priority: "10",
    ttlSec: PAPER_TTL_SEC,
    collapseId: `paper-${paper.date}`,
  };
}

/** Wakes the app after an edition lands so it can refresh its cache. No alert,
 *  sound or badge; iOS may delay or drop it. */
export function refreshPush(): PushNotification {
  return {
    payload: { aps: { "content-available": 1 }, kind: "refresh" },
    type: "background",
    priority: "5",
    ttlSec: REFRESH_TTL_SEC,
    collapseId: "refresh",
  };
}

export type PushTransport = (
  url: string,
  init: RequestInit
) => Promise<Response>;

export type SendOutcome =
  | "sent"
  | "disable"
  | "auth_error"
  | "retry"
  | "failed";

export interface SendResult {
  outcome: SendOutcome;
  status: number | null;
  reason: string | null;
  apnsId: string | null;
}

const HOSTS: Record<ApnsEnvironment, string> = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};
const SEND_TIMEOUT_MS = 10_000;

function outcomeFor(status: number, reason: string | null): SendOutcome {
  if (status === 200) return "sent";
  if (
    status === 410 ||
    (status === 400 &&
      (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic"))
  ) {
    return "disable";
  }
  if (
    status === 403 &&
    (reason === "ExpiredProviderToken" || reason === "InvalidProviderToken")
  ) {
    return "auth_error";
  }
  return status === 429 || status >= 500 ? "retry" : "failed";
}

export async function sendToDevice(
  config: ApnsConfig,
  device: { token: string; env: ApnsEnvironment },
  push: PushNotification,
  transport: PushTransport = (url, init) => fetch(url, init),
  nowMs: number = Date.now()
): Promise<SendResult> {
  // A bad key fails every device the same way, so it is not a per-device error.
  let jwt: string;
  try {
    jwt = await apnsJwt(config, nowMs);
  } catch (error) {
    return {
      outcome: "auth_error",
      status: null,
      reason: `signing_failed: ${(error as Error).name}`,
      apnsId: null,
    };
  }
  try {
    const res = await transport(
      `${HOSTS[device.env]}/3/device/${device.token}`,
      {
        method: "POST",
        headers: {
          authorization: `bearer ${jwt}`,
          "apns-topic": config.topic,
          "apns-push-type": push.type,
          "apns-priority": push.priority,
          "apns-expiration": String(Math.floor(nowMs / 1000) + push.ttlSec),
          "apns-collapse-id": push.collapseId,
        },
        body: JSON.stringify(push.payload),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }
    );
    let reason: string | null = null;
    if (res.status !== 200) {
      const body = (await res.json().catch(() => null)) as {
        reason?: unknown;
      } | null;
      reason = typeof body?.reason === "string" ? body.reason : null;
    }
    const outcome = outcomeFor(res.status, reason);
    if (outcome === "auth_error") clearApnsJwt();
    return {
      outcome,
      status: res.status,
      reason,
      apnsId: res.headers.get("apns-id"),
    };
  } catch (error) {
    // A fetch error can quote the URL, which carries the token.
    const message = (error instanceof Error ? error.message : String(error))
      .split(device.token)
      .join("[token]");
    return { outcome: "retry", status: null, reason: message, apnsId: null };
  }
}
