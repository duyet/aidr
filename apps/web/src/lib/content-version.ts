import { readPrimarySession } from "./db";

export interface ContentState {
  version: number;
  changedAt: number;
  purged: boolean;
}

const READ_SQL =
  "SELECT version, changed_at, purged_version FROM content_version WHERE id = 1";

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

export const RECENT_CONTENT_STATE_MS = 30_000;

let recent: { at: number; state: ContentState | null } | null = null;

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
