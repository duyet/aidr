-- Reader reports from the iPhone app and the website (POST /api/report,
-- worker/reader-reports.ts): one row per reader and thing reported. Replaces
-- media_reports (0087) and explain_reports (0092): their rows are copied below
-- and both tables stay, unread and unwritten, until a later migration drops them.
-- A note exists only on target 'feedback', is nulled after 90 days and is never
-- sent to a model or copied into a public issue.
CREATE TABLE IF NOT EXISTS reader_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT,
  lang TEXT CHECK (lang IN ('en', 'vi')),
  target TEXT NOT NULL CHECK (target IN ('summary', 'translation', 'picture', 'video', 'link', 'explain', 'feedback')),
  reason TEXT NOT NULL,
  length TEXT CHECK (length IN ('very_short', 'short', 'medium')),
  prompt_version INTEGER,
  media_url TEXT,
  explain_kind TEXT,
  provenance TEXT,
  note TEXT,
  client TEXT NOT NULL CHECK (client IN ('web', 'ios', 'extension')),
  app_version TEXT,
  reporter TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'acted', 'escalated', 'filed', 'dismissed')),
  issue INTEGER,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reader_reports_once
  ON reader_reports (COALESCE(item_id, ''), target, COALESCE(lang, ''), COALESCE(length, ''), COALESCE(media_url, ''), COALESCE(explain_kind, ''), COALESCE(provenance, ''), reporter)
  WHERE target != 'feedback';
CREATE INDEX IF NOT EXISTS idx_reader_reports_reporter
  ON reader_reports (reporter, created_at);
CREATE INDEX IF NOT EXISTS idx_reader_reports_item
  ON reader_reports (item_id, target, created_at);

INSERT OR IGNORE INTO reader_reports (item_id, target, reason, media_url, client, app_version, reporter, created_at)
  SELECT item_id,
         CASE kind WHEN 'image' THEN 'picture' ELSE 'video' END,
         CASE kind WHEN 'image' THEN 'wrong_picture' ELSE 'broken' END,
         media_url, 'ios', app_version, ip_hash, created_at
  FROM media_reports;

INSERT OR IGNORE INTO reader_reports (item_id, lang, target, reason, explain_kind, provenance, client, app_version, reporter, created_at)
  SELECT item_id, lang, 'explain', 'wrong', kind, provenance, 'ios', app_version, ip_hash, created_at
  FROM explain_reports;
