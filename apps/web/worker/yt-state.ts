export async function ytGet(
  db: D1Database,
  key: string,
  nowMs: number
): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT value FROM yt_state WHERE key = ? AND (expires_at IS NULL OR expires_at > ?)"
    )
    .bind(key, nowMs)
    .first<{ value: string }>();
  return row?.value ?? null;
}

export async function ytPut(
  db: D1Database,
  key: string,
  value: string,
  nowMs: number,
  ttlSec?: number
): Promise<void> {
  const expiresAt = ttlSec === undefined ? null : nowMs + ttlSec * 1000;
  await db.batch([
    db.prepare("DELETE FROM yt_state WHERE expires_at <= ?").bind(nowMs),
    db
      .prepare(
        "INSERT INTO yt_state (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at"
      )
      .bind(key, value, expiresAt),
  ]);
}

export async function ytDelete(
  db: D1Database,
  key: string,
  nowMs: number
): Promise<boolean> {
  const result = await db
    .prepare(
      "DELETE FROM yt_state WHERE key = ? AND (expires_at IS NULL OR expires_at > ?)"
    )
    .bind(key, nowMs)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}
