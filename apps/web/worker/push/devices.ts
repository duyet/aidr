/**
 * Push registrations (`push_devices`). Anonymous by design: the row is keyed by
 * the SHA-256 of the app's install id and holds no account id.
 */
import {
  INTEREST_IDS,
  type InterestId,
  timelineOfPushKind,
} from "../../src/lib/interests.js";
import type { Lang } from "../../src/lib/types.js";

export const pushEnabled = (env: { PUSH_ENABLED?: string }): boolean =>
  env.PUSH_ENABLED === "true";

export const PUSH_KINDS = [
  "trending",
  "edition",
  "weekly",
  "paper",
  "models",
] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export type ApnsEnvironment = "production" | "sandbox";

export interface Registration {
  installId: string;
  token: string;
  env: ApnsEnvironment;
  lang: Lang;
  kinds: PushKind[];
  /** Interest ids that narrow trending alerts. Empty means every story. */
  topics: InterestId[];
  tz: string | null;
  appVersion: string | null;
}

const INSTALL_ID_RE = /^[0-9a-f-]{36}$/i;
// Apple says the token length can change, so only a range is checked.
const TOKEN_RE = /^(?:[0-9a-f]{2}){32,100}$/;
const MAX_TOPICS = 12;
const TZ_RE = /^[A-Za-z0-9_+\-/]{1,64}$/;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

export function parseInstallId(body: unknown): string | null {
  const id = record(body).install_id;
  return typeof id === "string" && INSTALL_ID_RE.test(id) ? id : null;
}

export function parseRegistration(
  body: unknown
): Registration | { error: string } {
  const input = record(body);
  const installId = parseInstallId(body);
  if (!installId) return { error: "invalid_install_id" };
  const {
    token,
    env,
    lang,
    kinds,
    topics,
    tz,
    app_version: appVersion,
  } = input;
  if (typeof token !== "string" || !TOKEN_RE.test(token)) {
    return { error: "invalid_token" };
  }
  if (env !== "production" && env !== "sandbox")
    return { error: "invalid_env" };
  if (lang !== "en" && lang !== "vi") return { error: "invalid_lang" };
  if (!Array.isArray(kinds) || !kinds.every((k) => PUSH_KINDS.includes(k))) {
    return { error: "invalid_kinds" };
  }
  // A device is in one timeline, so one cap holds for the whole device.
  if (new Set(kinds.map((k) => timelineOfPushKind(k))).size > 1) {
    return { error: "invalid_kinds" };
  }
  if (
    topics != null &&
    !(
      Array.isArray(topics) &&
      topics.length <= MAX_TOPICS &&
      topics.every((t) => INTEREST_IDS.includes(t))
    )
  ) {
    return { error: "invalid_topics" };
  }
  if (tz != null && !(typeof tz === "string" && TZ_RE.test(tz))) {
    return { error: "invalid_tz" };
  }
  if (
    appVersion != null &&
    !(typeof appVersion === "string" && appVersion.length <= 32)
  ) {
    return { error: "invalid_app_version" };
  }
  return {
    installId,
    token,
    env,
    lang,
    kinds: PUSH_KINDS.filter((k) => kinds.includes(k)),
    topics: INTEREST_IDS.filter((id) => (topics ?? []).includes(id)),
    tz: tz ?? null,
    appVersion: appVersion ?? null,
  };
}

export async function installHash(installId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(installId.toLowerCase())
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function upsertDevice(
  db: D1Database,
  reg: Registration,
  nowMs: number
): Promise<void> {
  const hash = await installHash(reg.installId);
  // A reinstall gets a new install id with the same token.
  await db
    .prepare("DELETE FROM push_devices WHERE token = ? AND install_hash != ?")
    .bind(reg.token, hash)
    .run();
  await db
    .prepare(
      `INSERT INTO push_devices
         (install_hash, token, env, lang, kinds, topics, tz, app_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(install_hash) DO UPDATE SET
         token = excluded.token, env = excluded.env, lang = excluded.lang,
         kinds = excluded.kinds, topics = excluded.topics, tz = excluded.tz,
         app_version = excluded.app_version, updated_at = excluded.updated_at,
         disabled_at = NULL, disabled_reason = NULL`
    )
    .bind(
      hash,
      reg.token,
      reg.env,
      reg.lang,
      reg.kinds.join(","),
      reg.topics.join(","),
      reg.tz,
      reg.appVersion,
      nowMs,
      nowMs
    )
    .run();
}

export async function deleteDevice(
  db: D1Database,
  installId: string
): Promise<void> {
  await db
    .prepare("DELETE FROM push_devices WHERE install_hash = ?")
    .bind(await installHash(installId))
    .run();
}

export async function disableDevice(
  db: D1Database,
  token: string,
  reason: string,
  nowMs: number
): Promise<void> {
  await db
    .prepare(
      "UPDATE push_devices SET disabled_at = ?, disabled_reason = ? WHERE token = ?"
    )
    .bind(nowMs, reason, token)
    .run();
}
