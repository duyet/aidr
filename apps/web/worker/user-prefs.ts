/**
 * Reader preferences stored with a Clerk account (`user_prefs`, migration
 * 0091), behind `GET/PUT /api/me/prefs`. The iPhone app merges; the server
 * only checks the shape, caps the size and refuses a write that did not read
 * the latest revision, so two devices never overwrite each other blind.
 */

export const USER_PREFS_SCHEMA_VERSION = 1;
/** Characters of the PUT body. The app's document is about 2 KB today. */
export const USER_PREFS_MAX_BODY_CHARS = 16 * 1024;
export const USER_PREFS_MAX_FIELDS = 64;
/** A field stamp further ahead than this is clamped to now: a phone with a
 * clock in the future would otherwise win that field for ever. */
export const USER_PREFS_FUTURE_SKEW_MS = 5 * 60 * 1000;

const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_.]{0,47}$/;

export interface PrefsField {
  v: unknown;
  t: number;
}

export interface PrefsDoc {
  schemaVersion: number;
  fields: Record<string, PrefsField>;
}

export interface StoredPrefs {
  doc: PrefsDoc;
  revision: number;
  updatedAt: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The document the app sent, with stamps clamped, or why it was refused. */
export function parsePrefsDoc(
  body: unknown,
  now: number
): { doc: PrefsDoc } | { error: string } {
  if (!isPlainObject(body)) return { error: "invalid_body" };
  if (body.schemaVersion !== USER_PREFS_SCHEMA_VERSION) {
    return { error: "unsupported_schema" };
  }
  if (!isPlainObject(body.fields)) return { error: "invalid_fields" };
  const entries = Object.entries(body.fields);
  if (entries.length > USER_PREFS_MAX_FIELDS)
    return { error: "too_many_fields" };
  const fields: Record<string, PrefsField> = {};
  for (const [name, field] of entries) {
    if (!FIELD_NAME.test(name)) return { error: "invalid_field_name" };
    if (!isPlainObject(field) || !("v" in field)) {
      return { error: "invalid_field" };
    }
    const t = field.t;
    if (typeof t !== "number" || !Number.isSafeInteger(t) || t < 0) {
      return { error: "invalid_field_time" };
    }
    fields[name] = {
      v: field.v,
      t: t > now + USER_PREFS_FUTURE_SKEW_MS ? now : t,
    };
  }
  return { doc: { schemaVersion: USER_PREFS_SCHEMA_VERSION, fields } };
}

/** `"3"` for revision 3. Strong: the stored document is byte-stable. */
export function prefsEtag(revision: number): string {
  return `"${revision}"`;
}

/** The revision an If-Match names, or null when it names none or several. */
export function parseIfMatch(header: string | null): number | null {
  const match = header?.trim().match(/^(?:W\/)?"(\d{1,15})"$/);
  return match ? Number(match[1]) : null;
}

const DELETED_ACCOUNT = `EXISTS (SELECT 1 FROM clerk_users WHERE id = ? AND deleted_at IS NOT NULL)`;

export async function readUserPrefs(
  db: D1Database,
  userId: string
): Promise<StoredPrefs | null> {
  const row = await db
    .prepare(
      "SELECT doc, revision, updated_at FROM user_prefs WHERE user_id = ?"
    )
    .bind(userId)
    .first<{ doc: string; revision: number; updated_at: number }>();
  if (!row) return null;
  return {
    doc: JSON.parse(row.doc) as PrefsDoc,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

export type WriteResult =
  | { ok: true; stored: StoredPrefs }
  | { ok: false; reason: "conflict" | "deleted" };

/**
 * Creates the row (`expected` null) or replaces revision `expected`. Refused
 * for an account Clerk has deleted: the app deletes the account itself, and a
 * debounced write can still arrive inside the session token's minute.
 */
export async function writeUserPrefs(
  db: D1Database,
  userId: string,
  doc: PrefsDoc,
  expected: number | null,
  now: number
): Promise<WriteResult> {
  const json = JSON.stringify(doc);
  const result =
    expected === null
      ? await db
          .prepare(
            `INSERT INTO user_prefs (user_id, doc, schema_version, revision, created_at, updated_at)
             SELECT ?, ?, ?, 1, ?, ? WHERE NOT ${DELETED_ACCOUNT}
             ON CONFLICT(user_id) DO NOTHING`
          )
          .bind(userId, json, doc.schemaVersion, now, now, userId)
          .run()
      : await db
          .prepare(
            `UPDATE user_prefs
                SET doc = ?, schema_version = ?, revision = revision + 1, updated_at = ?
              WHERE user_id = ? AND revision = ? AND NOT ${DELETED_ACCOUNT}`
          )
          .bind(json, doc.schemaVersion, now, userId, expected, userId)
          .run();
  if ((result.meta?.changes ?? 0) > 0) {
    return {
      ok: true,
      stored: { doc, revision: (expected ?? 0) + 1, updatedAt: now },
    };
  }
  const deleted = await db
    .prepare(`SELECT ${DELETED_ACCOUNT} AS gone`)
    .bind(userId)
    .first<{ gone: number }>();
  return { ok: false, reason: deleted?.gone ? "deleted" : "conflict" };
}

/** Called for a Clerk `user.deleted` delivery. */
export async function deleteUserPrefs(
  db: Pick<D1Database, "prepare">,
  userId: string
): Promise<void> {
  await db
    .prepare("DELETE FROM user_prefs WHERE user_id = ?")
    .bind(userId)
    .run();
}
