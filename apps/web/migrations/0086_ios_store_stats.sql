-- App Store Connect numbers for AI;DR for iPhone, one row per UTC day and
-- metric (installs, deletions, sessions, devices). Written by the daily
-- ios-analytics workflow through POST /api/admin/ios/store-stats; read by the
-- admin Clients panel. Re-posting a day replaces its row, so a rerun is safe.
CREATE TABLE IF NOT EXISTS ios_store_stats (
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day, metric)
);
