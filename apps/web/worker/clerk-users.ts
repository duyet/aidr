import { toEpochSeconds } from "./time.js";

export const CLERK_USERS_MIGRATION = "0026_clerk_users.sql";
const CLERK_USERS_TABLE = "clerk_users";

type DbLike = Pick<D1Database, "prepare" | "batch">;

export const CLERK_USERS_COUNT_SQL = `SELECT COUNT(*) AS c
  FROM ${CLERK_USERS_TABLE}
  WHERE deleted_at IS NULL`;

// A scrubbed deletion (deleted_at set and email NULL) is never updated, so
// clerk-sync and a late user.created cannot write the account back.
export const CLERK_USER_UPSERT_SQL = `INSERT INTO ${CLERK_USERS_TABLE} (
  id, email, email_verified, created_at, updated_at, deleted_at,
  source_updated_at
)
VALUES (?, ?, ?, ?, ?, NULL, ?)
ON CONFLICT(id) DO UPDATE SET
  email = excluded.email,
  email_verified = excluded.email_verified,
  updated_at = excluded.updated_at,
  deleted_at = CASE
    WHEN ${CLERK_USERS_TABLE}.deleted_at IS NOT NULL
     AND ${CLERK_USERS_TABLE}.deleted_at > excluded.updated_at
    THEN ${CLERK_USERS_TABLE}.deleted_at
    ELSE NULL
  END,
  source_updated_at = COALESCE(
    excluded.source_updated_at,
    ${CLERK_USERS_TABLE}.source_updated_at
  )
WHERE (${CLERK_USERS_TABLE}.deleted_at IS NULL OR ${CLERK_USERS_TABLE}.email IS NOT NULL)
  AND (excluded.source_updated_at IS NULL
   OR ${CLERK_USERS_TABLE}.source_updated_at IS NULL
   OR excluded.source_updated_at >= ${CLERK_USERS_TABLE}.source_updated_at)`;

export const CLERK_USER_DELETE_SQL = `UPDATE ${CLERK_USERS_TABLE}
   SET deleted_at = ?, updated_at = ?
 WHERE id = ?`;

export interface ClerkUserSyncRow {
  id: string;
  email: string | null;
  emailVerified?: boolean;
  verifiedEmails?: readonly string[];
  createdAt: number;
  updatedAt: number;
  sourceUpdatedAt?: number | null;
}

function bindArgs(row: ClerkUserSyncRow): unknown[] {
  return [
    row.id,
    row.email,
    row.emailVerified ? 1 : 0,
    row.createdAt,
    row.updatedAt,
    row.sourceUpdatedAt ?? null,
  ];
}

function prepareClerkUserUpsert(
  db: Pick<D1Database, "prepare">,
  row: ClerkUserSyncRow
): D1PreparedStatement {
  return db.prepare(CLERK_USER_UPSERT_SQL).bind(...bindArgs(row));
}

// A scrubbed account (deleted_at set, email gone) never takes an address
// back. A soft-deleted row that still has an email keeps the timestamp
// check, so a newer Clerk update can still claim that address.
const STALE_TOMBSTONE_SQL = `EXISTS (
    SELECT 1 FROM ${CLERK_USERS_TABLE}
     WHERE id = ?
       AND (
         (deleted_at IS NOT NULL AND email IS NULL)
         OR (deleted_at IS NOT NULL AND deleted_at > ?)
         OR source_updated_at > ?
       )
  )`;

function clerkVerifiedEmailStatements(
  db: Pick<D1Database, "prepare">,
  userId: string,
  emails: readonly string[],
  receivedAt: number,
  sourceUpdatedAt: number | null
): D1PreparedStatement[] {
  const unique = [
    ...new Set(emails.map((email) => email.trim().toLowerCase())),
  ].filter((email) => email.includes("@"));
  return [
    db
      .prepare(
        `DELETE FROM clerk_verified_emails
          WHERE user_id = ?
            AND NOT ${STALE_TOMBSTONE_SQL}`
      )
      .bind(userId, userId, receivedAt, sourceUpdatedAt),
    ...unique.map((email) =>
      db
        .prepare(
          `DELETE FROM clerk_verified_emails
            WHERE email = ?
              AND user_id <> ?
              AND user_id IN (
                SELECT id FROM ${CLERK_USERS_TABLE} WHERE deleted_at IS NOT NULL
              )
              AND NOT ${STALE_TOMBSTONE_SQL}`
        )
        .bind(email, userId, userId, receivedAt, sourceUpdatedAt)
    ),
    ...unique.map((email) =>
      db
        .prepare(
          `INSERT INTO clerk_verified_emails (user_id, email)
           SELECT ?, ?
            WHERE NOT ${STALE_TOMBSTONE_SQL}`
        )
        .bind(userId, email, userId, receivedAt, sourceUpdatedAt)
    ),
  ];
}

export async function upsertClerkUser(
  db: DbLike,
  row: ClerkUserSyncRow
): Promise<void> {
  await db.batch([
    prepareClerkUserUpsert(db, row),
    ...(row.verifiedEmails
      ? clerkVerifiedEmailStatements(
          db,
          row.id,
          row.verifiedEmails,
          row.updatedAt,
          row.sourceUpdatedAt ?? null
        )
      : []),
  ]);
}

export async function upsertClerkUsers(
  db: DbLike,
  rows: readonly ClerkUserSyncRow[]
): Promise<void> {
  if (rows.length === 0) return;
  await db.batch(
    rows.flatMap((row) => [
      prepareClerkUserUpsert(db, row),
      ...(row.verifiedEmails
        ? clerkVerifiedEmailStatements(
            db,
            row.id,
            row.verifiedEmails,
            row.updatedAt,
            row.sourceUpdatedAt ?? null
          )
        : []),
    ])
  );
}

export async function softDeleteClerkUser(
  db: Pick<D1Database, "prepare">,
  id: string,
  at: number
): Promise<void> {
  await db.prepare(CLERK_USER_DELETE_SQL).bind(at, at, id).run();
}

export async function listVerifiedEmails(
  db: Pick<D1Database, "prepare">,
  userId: string
): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT email FROM clerk_verified_emails WHERE user_id = ? ORDER BY email`
    )
    .bind(userId)
    .all<{ email: string }>();
  return (results ?? []).map((row) => row.email);
}

export async function countClerkUsers(
  db: Pick<D1Database, "prepare">
): Promise<number> {
  const row = await db.prepare(CLERK_USERS_COUNT_SQL).first<{ c: number }>();
  const total = Number(row?.c ?? 0);
  return Number.isSafeInteger(total) && total >= 0 ? total : 0;
}

const CLERK_USERS_API = "https://api.clerk.com/v1/users";
const BACKFILL_PAGE_LIMIT = 100;
const BACKFILL_MAX_PAGES = 20;
const CLERK_TIMEOUT_MS = 10_000;
const MAX_EMAIL_LENGTH = 320;

interface ClerkBackfillEnv {
  DB?: D1Database;
  CLERK_SECRET_KEY?: string;
}

interface ClerkBackfillResult {
  status: "ok" | "unconfigured" | "error";
  synced: number;
  pages: number;
  total: number | null;
  error?: string;
}

export function parseClerkUserTotal(payload: unknown): number | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const raw = (payload as { total_count?: unknown }).total_count;
  const total =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d+$/.test(raw.trim())
        ? Number(raw.trim())
        : Number.NaN;

  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function isClerkUserId(value: unknown): value is string {
  return typeof value === "string" && /^user_[A-Za-z0-9_-]{1,64}$/.test(value);
}

export function clerkUserEmail(data: Record<string, unknown>): string | null {
  const addresses = Array.isArray(data.email_addresses)
    ? data.email_addresses
    : [];
  const primaryId =
    typeof data.primary_email_address_id === "string"
      ? data.primary_email_address_id
      : null;

  const candidates: string[] = [];
  for (const entry of addresses) {
    if (!entry || typeof entry !== "object") continue;
    const value = (entry as { email_address?: unknown }).email_address;
    if (typeof value !== "string") continue;
    if (primaryId && (entry as { id?: unknown }).id === primaryId) {
      candidates.unshift(value);
    } else {
      candidates.push(value);
    }
  }
  if (typeof data.email_address === "string")
    candidates.push(data.email_address);

  for (const candidate of candidates) {
    const email = candidate.trim();
    if (!email || email.length > MAX_EMAIL_LENGTH) continue;
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) continue;
    return email;
  }
  return null;
}

export function clerkVerifiedEmails(data: Record<string, unknown>): string[] {
  if (!Array.isArray(data.email_addresses)) return [];
  const emails: string[] = [];
  for (const entry of data.email_addresses) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as {
      email_address?: unknown;
      verification?: { status?: unknown } | null;
    };
    if (typeof record.email_address !== "string") continue;
    if (record.verification?.status !== "verified") continue;
    const email = record.email_address.trim().toLowerCase();
    if (!email || email.length > MAX_EMAIL_LENGTH) continue;
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) continue;
    emails.push(email);
  }
  return [...new Set(emails)];
}

export function clerkEmailVerified(
  data: Record<string, unknown>,
  email: string | null
): boolean {
  if (!email || !Array.isArray(data.email_addresses)) return false;
  return data.email_addresses.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const record = entry as {
      email_address?: unknown;
      verification?: { status?: unknown } | null;
    };
    return (
      typeof record.email_address === "string" &&
      record.email_address.trim().toLowerCase() ===
        email.trim().toLowerCase() &&
      record.verification?.status === "verified"
    );
  });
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

export function parseClerkUserList(
  payload: unknown,
  nowSec: number
): ClerkUserSyncRow[] {
  const data = Array.isArray(payload)
    ? payload
    : payload &&
        typeof payload === "object" &&
        Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : [];

  const rows: ClerkUserSyncRow[] = [];
  for (const entry of data) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const user = entry as Record<string, unknown>;
    if (!isClerkUserId(user.id)) continue;
    const email = clerkUserEmail(user);
    const sourceUpdatedAt = epochSecondsOrNull(user.updated_at);
    rows.push({
      id: user.id,
      email,
      emailVerified: clerkEmailVerified(user, email),
      verifiedEmails: clerkVerifiedEmails(user),
      createdAt: epochSecondsOrNull(user.created_at) ?? nowSec,
      updatedAt: nowSec,
      ...(sourceUpdatedAt === null ? {} : { sourceUpdatedAt }),
    });
  }
  return rows;
}

type ClerkUserSyncStatus =
  "ok" | "unconfigured" | "not_found" | "throttled" | "error";

const CLERK_SYNC_MIN_INTERVAL_SEC = 10;

async function claimClerkSync(
  db: Pick<D1Database, "prepare">,
  userId: string,
  nowSec: number
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO clerk_sync_attempts (user_id, last_at) VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET last_at = excluded.last_at
        WHERE clerk_sync_attempts.last_at <= ?`
    )
    .bind(userId, nowSec, nowSec - CLERK_SYNC_MIN_INTERVAL_SEC)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function syncClerkUserById(
  env: ClerkBackfillEnv,
  userId: string,
  fetcher: typeof fetch = fetch
): Promise<ClerkUserSyncStatus> {
  const secret = env.CLERK_SECRET_KEY?.trim();
  if (!secret) return "unconfigured";
  if (!env.DB || !isClerkUserId(userId)) return "error";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CLERK_TIMEOUT_MS);
  try {
    if (!(await claimClerkSync(env.DB, userId, toEpochSeconds(Date.now())))) {
      return "throttled";
    }
    const response = await fetcher(
      `${CLERK_USERS_API}/${encodeURIComponent(userId)}`,
      {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${secret}`,
        },
        signal: controller.signal,
      }
    );
    if (response.status === 404) return "not_found";
    if (!response.ok) return "error";
    const payload: unknown = await response.json().catch(() => null);
    const [row] = parseClerkUserList([payload], toEpochSeconds(Date.now()));
    if (!row) return "error";
    const clerkUpdatedAt = epochSecondsOrNull(
      (payload as { updated_at?: unknown }).updated_at
    );
    await upsertClerkUser(env.DB, {
      ...row,
      updatedAt: clerkUpdatedAt ?? row.updatedAt,
    });
    return "ok";
  } catch {
    return "error";
  } finally {
    clearTimeout(timeout);
  }
}

export async function backfillClerkUsers(
  env: ClerkBackfillEnv,
  fetcher: typeof fetch = fetch
): Promise<ClerkBackfillResult> {
  const secret = env.CLERK_SECRET_KEY?.trim();
  if (!secret) {
    return { status: "unconfigured", synced: 0, pages: 0, total: null };
  }
  if (!env.DB) {
    return {
      status: "error",
      synced: 0,
      pages: 0,
      total: null,
      error: "D1 binding DB not configured",
    };
  }

  let synced = 0;
  let pages = 0;
  let total: number | null = null;

  try {
    for (let page = 0; page < BACKFILL_MAX_PAGES; page += 1) {
      const url = `${CLERK_USERS_API}?limit=${BACKFILL_PAGE_LIMIT}&offset=${
        page * BACKFILL_PAGE_LIMIT
      }&order_by=-created_at`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CLERK_TIMEOUT_MS);
      let response: Response;
      try {
        response = await fetcher(url, {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${secret}`,
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        return {
          status: "error",
          synced,
          pages,
          total,
          error: `clerk responded ${response.status}`,
        };
      }

      const payload: unknown = await response.json().catch(() => null);
      if (page === 0) total = parseClerkUserTotal(payload);
      const nowSec = toEpochSeconds(Date.now());
      const rows = parseClerkUserList(payload, nowSec);
      pages += 1;
      if (rows.length === 0) return { status: "ok", synced, pages, total };

      await upsertClerkUsers(env.DB, rows);
      synced += rows.length;
      if (rows.length < BACKFILL_PAGE_LIMIT) break;
    }
  } catch (error) {
    return {
      status: "error",
      synced,
      pages,
      total,
      error: error instanceof Error ? error.name : "clerk request failed",
    };
  }

  return { status: "ok", synced, pages, total };
}
