let schemaReady = false;

export async function ensureMailSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;
  for (const sql of [
    "ALTER TABLE subscribers ADD COLUMN digest_size INTEGER NOT NULL DEFAULT 5",
    "ALTER TABLE subscribers ADD COLUMN frequency TEXT NOT NULL DEFAULT 'daily'",
    "ALTER TABLE subscribers ADD COLUMN last_weekly_sent TEXT",
    "ALTER TABLE subscribers ADD COLUMN weekly_day INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE subscribers ADD COLUMN mail_font TEXT NOT NULL DEFAULT 'sans'",
  ]) {
    try {
      await db.prepare(sql).run();
    } catch {}
  }
  schemaReady = true;
}

export function resetMailSchemaCache(): void {
  schemaReady = false;
}
