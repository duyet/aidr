import { eraseDeletedAccount } from "./account-deletion.js";
import {
  type ClerkUserSyncRow,
  clerkEmailVerified,
  clerkUserEmail,
  clerkVerifiedEmails,
  upsertClerkUser,
} from "./clerk-users.js";
import { toEpochSeconds } from "./time.js";
import type { Env } from "./types.js";

export const CLERK_WEBHOOK_PATH = "/api/webhooks/clerk";

const SVIX_ID_HEADER = "svix-id";
const SVIX_TIMESTAMP_HEADER = "svix-timestamp";
const SVIX_SIGNATURE_HEADER = "svix-signature";
const SVIX_TYPE_HEADER = "svix-type";
const SECRET_PREFIX = "whsec_";
const SIGNATURE_VERSION = "v1";

export const CLERK_WEBHOOK_TOLERANCE_SECONDS = 300;
export const CLERK_WEBHOOK_MAX_BODY_BYTES = 65_536;
const MIN_SECRET_BYTES = 16;

export const CLERK_USER_ID_PATTERN = /^user_[A-Za-z0-9_-]{1,64}$/;

type ClerkWebhookEventType = "user.created" | "user.updated" | "user.deleted";

export interface ClerkWebhookEnv {
  DB?: D1Database;
  CLERK_WEBHOOK_SECRET?: string;
  STORY_AGENT?: Env["STORY_AGENT"];
}

type ClerkWebhookVerifyReason =
  | "verified"
  | "missing_headers"
  | "malformed_secret"
  | "malformed_timestamp"
  | "stale_timestamp"
  | "signature_mismatch";

interface ClerkWebhookVerification {
  verified: boolean;
  reason: ClerkWebhookVerifyReason;
  timestamp: number | null;
}

function base64ToBytes(value: string): Uint8Array | null {
  if (!value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const binary = atob(value);
    if (binary.length === 0) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function decodeClerkWebhookSecret(secret: string): Uint8Array | null {
  const trimmed = secret.trim();
  if (!trimmed.startsWith(SECRET_PREFIX)) return null;
  const bytes = base64ToBytes(trimmed.slice(SECRET_PREFIX.length));
  if (!bytes || bytes.length < MIN_SECRET_BYTES) return null;
  return bytes;
}

async function hmacSha256(
  key: Uint8Array,
  data: Uint8Array
): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    data as BufferSource
  );
  return new Uint8Array(signature);
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

function parseSignatureHeader(header: string): Uint8Array[] {
  const candidates: Uint8Array[] = [];
  for (const part of header.split(" ")) {
    const comma = part.indexOf(",");
    if (comma <= 0) continue;
    const version = part.slice(0, comma);
    const value = part.slice(comma + 1);
    if (version !== SIGNATURE_VERSION || !value) continue;
    const bytes = base64ToBytes(value);
    if (bytes) candidates.push(bytes);
  }
  return candidates;
}

export async function verifyClerkWebhookSignature(args: {
  headers: Headers;
  body: string;
  secret: string;
  nowMs?: number;
  toleranceSeconds?: number;
}): Promise<ClerkWebhookVerification> {
  const { headers, body, secret } = args;
  const id = headers.get(SVIX_ID_HEADER);
  const timestamp = headers.get(SVIX_TIMESTAMP_HEADER);
  const signature = headers.get(SVIX_SIGNATURE_HEADER);

  if (!id || !timestamp || !signature) {
    return { verified: false, reason: "missing_headers", timestamp: null };
  }

  const key = decodeClerkWebhookSecret(secret);
  if (!key) {
    return { verified: false, reason: "malformed_secret", timestamp: null };
  }

  if (!/^\d+$/.test(timestamp.trim())) {
    return {
      verified: false,
      reason: "malformed_timestamp",
      timestamp: null,
    };
  }
  const timestampSec = Number(timestamp.trim());
  const tolerance = args.toleranceSeconds ?? CLERK_WEBHOOK_TOLERANCE_SECONDS;
  const nowSec = toEpochSeconds(args.nowMs ?? Date.now());
  if (Math.abs(nowSec - timestampSec) > tolerance) {
    return { verified: false, reason: "stale_timestamp", timestamp: null };
  }

  const expected = await hmacSha256(
    key,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`)
  );
  const received = parseSignatureHeader(signature);
  if (received.some((candidate) => equalBytes(candidate, expected))) {
    return { verified: true, reason: "verified", timestamp: timestampSec };
  }
  return { verified: false, reason: "signature_mismatch", timestamp: null };
}

interface ParsedClerkUserEvent {
  type: ClerkWebhookEventType;
  receivedAt: number;
  row: ClerkUserSyncRow | null;
  id: string;
}

const WEBHOOK_ID_RETENTION_SECONDS = 3 * 86_400;

async function webhookIdSeen(db: D1Database, svixId: string): Promise<boolean> {
  const hit = await db
    .prepare("SELECT 1 AS seen FROM clerk_webhook_ids WHERE svix_id = ?")
    .bind(svixId)
    .first();
  return hit !== null;
}

async function recordWebhookId(
  db: D1Database,
  svixId: string,
  now: number
): Promise<void> {
  await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO clerk_webhook_ids (svix_id, received_at) VALUES (?, ?)"
      )
      .bind(svixId, now),
    db
      .prepare("DELETE FROM clerk_webhook_ids WHERE received_at < ?")
      .bind(now - WEBHOOK_ID_RETENTION_SECONDS),
  ]);
}

type ClerkWebhookEventResult =
  | { action: "handled"; event: ParsedClerkUserEvent }
  | { action: "ignored"; type: string };

type ClerkEventParseResult =
  { ok: true; result: ClerkWebhookEventResult } | { ok: false; error: string };

const HANDLED_EVENT_TYPES: ClerkWebhookEventType[] = [
  "user.created",
  "user.updated",
  "user.deleted",
];

export function clerkEventType(
  headers: Headers,
  payload: unknown
): string | null {
  const header = headers.get(SVIX_TYPE_HEADER);
  let body: string | null = null;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const type = (payload as { type?: unknown }).type;
    if (typeof type === "string" && type) body = type;
  }
  if (body && header && header !== body) return null;
  return body ?? header ?? null;
}

function epochSecondsOrNull(value: unknown): number | null {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : Number.NaN;
  return Number.isFinite(numeric) && numeric > 0
    ? toEpochSeconds(numeric)
    : null;
}

export function parseClerkUserEvent(
  payload: unknown,
  type: string | null,
  receivedAt: number
): ClerkEventParseResult {
  if (!type) return { ok: false, error: "missing event type" };
  if (!HANDLED_EVENT_TYPES.includes(type as ClerkWebhookEventType)) {
    return { ok: true, result: { action: "ignored", type } };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "invalid payload" };
  }

  const data = (payload as { data?: unknown }).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "missing event data" };
  }

  const user = data as Record<string, unknown>;
  const id = user.id;
  if (typeof id !== "string" || !CLERK_USER_ID_PATTERN.test(id)) {
    return { ok: false, error: "invalid user id" };
  }

  const eventType = type as ClerkWebhookEventType;
  if (eventType === "user.deleted") {
    return {
      ok: true,
      result: {
        action: "handled",
        event: { type: eventType, receivedAt, row: null, id },
      },
    };
  }

  const createdAt = epochSecondsOrNull(user.created_at) ?? receivedAt;
  const email = clerkUserEmail(user);
  return {
    ok: true,
    result: {
      action: "handled",
      event: {
        type: eventType,
        receivedAt,
        id,
        row: {
          id,
          email,
          emailVerified: clerkEmailVerified(user, email),
          verifiedEmails: clerkVerifiedEmails(user),
          createdAt,
          updatedAt: receivedAt,
          sourceUpdatedAt: epochSecondsOrNull(user.updated_at),
        },
      },
    },
  };
}

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function handleClerkWebhook(
  request: Request,
  env: ClerkWebhookEnv
): Promise<Response> {
  const secret = env.CLERK_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return json(503, { error: "clerk webhook not configured" });
  }

  const body = await request.text();
  if (body.length > CLERK_WEBHOOK_MAX_BODY_BYTES) {
    return json(413, { error: "payload too large" });
  }

  const verification = await verifyClerkWebhookSignature({
    headers: request.headers,
    body,
    secret,
  });
  if (!verification.verified || verification.timestamp === null) {
    console.warn("clerk webhook rejected:", verification.reason);
    return json(401, { error: "invalid signature" });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json(400, { error: "invalid payload" });
  }

  const parsed = parseClerkUserEvent(
    payload,
    clerkEventType(request.headers, payload),
    verification.timestamp
  );
  if (!parsed.ok) {
    console.warn("clerk webhook payload rejected:", parsed.error);
    return json(400, { error: parsed.error });
  }
  if (parsed.result.action === "ignored") {
    return json(200, { received: true, action: "ignored" });
  }

  const { event } = parsed.result;
  if (!env.DB) {
    return json(503, { error: "D1 binding DB not configured" });
  }

  const svixId = request.headers.get(SVIX_ID_HEADER) ?? "";
  try {
    if (await webhookIdSeen(env.DB, svixId)) {
      return json(200, { received: true, action: "duplicate" });
    }
    if (event.type === "user.deleted") {
      await eraseDeletedAccount(env.DB, event.id, event.receivedAt);
      // A failure answers 500, so Clerk delivers the deletion again.
      // The svix id is recorded only after the wipe, so a failed wipe retries.
      const agents = env.STORY_AGENT;
      if (agents) await agents.get(agents.idFromName(event.id)).purge();
      await recordWebhookId(env.DB, svixId, event.receivedAt);
      return json(200, { received: true, action: "deleted" });
    }
    if (event.row) {
      await upsertClerkUser(env.DB, event.row);
    }
    await recordWebhookId(env.DB, svixId, event.receivedAt);
    return json(200, { received: true, action: "upserted" });
  } catch (error) {
    console.error("clerk webhook sync failed:", error);
    return json(500, { error: "sync failed" });
  }
}
