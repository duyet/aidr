import { readPrimarySession } from "./db";

/**
 * The site's content version: one D1 row (migration 0097) that an ingest run
 * or an editor bumps whenever published content changes. It keys the Worker
 * cache's edition pages and decides how long Workers Cache may keep edition
 * responses (`edge-policy.ts`).
 */
export interface ContentState {
  version: number;
  /** Epoch seconds of the last bump. */
  changedAt: number;
  /** The Workers Cache purge for `version` succeeded. */
  purged: boolean;
}

const READ_SQL =
  "SELECT version, changed_at, purged_version FROM content_version WHERE id = 1";

/**
 * Read from the primary: a replica that lags the bump would hand a purged
 * edge the previous edition for its whole lifetime. Null when the table is
 * missing or unreadable, which callers treat as "no long-lived caching".
 */
export async function readContentState(
  db: D1Database | undefined
): Promise<ContentState | null> {
  if (!db) return null;
  try {
    const row = await readPrimarySession(db).prepare(READ_SQL).first<{
      version: number;
      changed_at: number;
      purged_version: number;
    }>();
    if (typeof row?.version !== "number") return null;
    return {
      version: row.version,
      changedAt: row.changed_at,
      purged: row.purged_version === row.version,
    };
  } catch {
    return null;
  }
}

/** How long an isolate reuses a read for responses no shared cache stores. */
export const RECENT_CONTENT_STATE_MS = 30_000;

let recent: { at: number; state: ContentState | null } | null = null;

/**
 * The state as of at most `RECENT_CONTENT_STATE_MS` ago. Only for a response
 * that stays private to its reader (bare `/`): a copy a shared cache keeps
 * must come from `readContentState`.
 */
export async function recentContentState(
  db: D1Database | undefined
): Promise<ContentState | null> {
  if (recent && Date.now() - recent.at <= RECENT_CONTENT_STATE_MS) {
    return recent.state;
  }
  const state = await readContentState(db);
  recent = { at: Date.now(), state };
  return state;
}

/** The new version, or null when the table is missing. */
export async function bumpContentVersion(
  db: D1Database,
  nowS: number
): Promise<number | null> {
  const row = await db
    .prepare(
      "UPDATE content_version SET version = version + 1, changed_at = ? WHERE id = 1 RETURNING version"
    )
    .bind(nowS)
    .first<{ version: number }>();
  return row?.version ?? null;
}

/** A no-op when the version moved on since the purge was sent. */
export async function markEdgePurged(
  db: D1Database,
  version: number
): Promise<void> {
  await db
    .prepare(
      "UPDATE content_version SET purged_version = ? WHERE id = 1 AND version = ?"
    )
    .bind(version, version)
    .run();
}
