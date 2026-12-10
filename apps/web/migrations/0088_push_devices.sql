-- iPhone push registrations and push jobs. A registration is anonymous: the app
-- makes a random install id, keeps it in the Keychain, and sends it with every
-- change. Only its SHA-256 is stored, so the table cannot be used to act as a
-- device. No account column: a device token is never linked to a person.
-- Times are epoch milliseconds, like notifications.posted_at.
CREATE TABLE IF NOT EXISTS push_devices (
  install_hash TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  env TEXT NOT NULL CHECK (env IN ('production', 'sandbox')),
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  -- Comma list, subset of trending,edition,weekly. Empty means no alerts.
  kinds TEXT NOT NULL DEFAULT '',
  tz TEXT,
  app_version TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  disabled_at INTEGER,
  disabled_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_push_devices_token ON push_devices(token);
CREATE INDEX IF NOT EXISTS idx_push_devices_active ON push_devices(lang, disabled_at);

-- One row per push the server decided on, so a retried step or a replayed
-- workflow never sends twice. cursor is the last push_devices rowid done, so a
-- retried page resumes after it. A row with lang '*' and ref '' marks a kind as
-- started: what was already posted at that moment is seeded, never sent.
CREATE TABLE IF NOT EXISTS push_jobs (
  kind TEXT NOT NULL,
  lang TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  cursor INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER,
  PRIMARY KEY (kind, lang, ref)
);
CREATE INDEX IF NOT EXISTS idx_push_jobs_recent ON push_jobs(lang, created_at);
