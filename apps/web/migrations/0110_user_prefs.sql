-- The iPhone app's reader preferences for a signed-in account, so a second
-- device signed in to the same account gets them. A signed-out reader has no
-- row: the app keeps everything on the device and sends nothing. One row per
-- Clerk user id. doc is the app's JSON document ({"schemaVersion":1,
-- "fields":{name:{"v":value,"t":ms}}}), validated by worker/user-prefs.ts; the
-- server never merges, the app does. revision is the ETag: each write must name
-- the revision it read (If-Match), or create with If-None-Match: *. A Clerk
-- user.deleted delivery deletes the row. Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id TEXT PRIMARY KEY,
  doc TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
