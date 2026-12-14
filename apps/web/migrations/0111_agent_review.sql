-- Claude review agent (ALGORITHM.md "Review agent"): a daily GitHub Actions
-- run reads the day's edition and records what it would fix. agent_runs has
-- one row per run (the GitHub run id), with its mode, model, cost and report.
-- agent_actions has one row per fix the run proposed: kind, target, the
-- "before" and "after" JSON of the columns it changes, and its status. A fix
-- is unique per (run_id, kind, target), so a retried run updates its own
-- proposals and never doubles them. Content changes only when a fix is
-- applied, and undo writes "before" back. Times are epoch milliseconds.
-- Rollback: additive. Roll the Worker back, then
-- DROP TABLE IF EXISTS agent_actions; DROP TABLE IF EXISTS agent_runs;
-- See docs/decisions/migration-rollback.md.
CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('propose', 'apply')),
  model TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  report TEXT,
  outcome TEXT,
  turns INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd REAL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_started ON agent_runs(started_at);

CREATE TABLE IF NOT EXISTS agent_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  lang TEXT CHECK (lang IN ('en', 'vi')),
  before TEXT,
  after TEXT NOT NULL,
  reason TEXT NOT NULL,
  issues TEXT,
  status TEXT NOT NULL CHECK (status IN ('proposed', 'applied', 'undone', 'rejected')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  applied_at INTEGER,
  undone_at INTEGER,
  UNIQUE (run_id, kind, target)
);
CREATE INDEX IF NOT EXISTS idx_agent_actions_applied ON agent_actions(applied_at);
