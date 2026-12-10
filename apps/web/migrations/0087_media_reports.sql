-- Reader reports of a bad story picture or video, sent from the iPhone app
-- (POST /api/report, worker/media-reports.ts). One row per story, media URL
-- and reporter IP hash, so a repeat tap does not add rows. Read by
-- GET /api/admin/media-reports and the list_media_reports MCP tool.
CREATE TABLE IF NOT EXISTS media_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  media_url TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  app_version TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (item_id, media_url, ip_hash)
);

CREATE INDEX IF NOT EXISTS idx_media_reports_ip_created
  ON media_reports (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_media_reports_created
  ON media_reports (created_at);
