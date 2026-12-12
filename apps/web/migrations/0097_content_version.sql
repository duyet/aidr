-- One row that names the site's published content (plans/cache-scale-2026-12.md).
-- `version` goes up each time an ingest run or an editor changes what
-- readers see; `purged_version` is the last version whose Workers Cache
-- purge succeeded. The Worker gives edition responses the long edge lifetime
-- only while the two match, so a purge that fails leaves today's short one.
-- Rollback: DROP TABLE content_version; the Worker then reads no state and
-- serves every route with its own Cache-Control, as before this migration.
CREATE TABLE IF NOT EXISTS content_version (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL,
  changed_at INTEGER NOT NULL,
  purged_version INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO content_version (id, version, changed_at)
VALUES (1, 1, unixepoch());
