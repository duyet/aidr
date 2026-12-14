-- Paper trend history and paper decks (plans/paper-analyzer-2026-12/DESIGN.md
-- §5 and §7, the /papers "Visual first" page).
--
-- paper_trend_days: one row per paper and UTC day, written once a day by the
-- `paper-dossier` step from the trend ranking it already computes
-- (worker/papers/trend-load.ts). `rank` is 1..N inside the 14-day window;
-- only the top ranks are kept. The insert skips an existing (paper_id, day),
-- so a rerun writes nothing. /papers draws a sparkline from 3 or more days.
--
-- paper_decks: one row per paper and language, the Deck JSON of
-- src/lib/paper-deck.ts (NULL while generation fails). A language never
-- falls back to the other. The deck step (unit 5) writes it; until then the
-- table is empty in production and /papers shows each paper without a deck.
--
-- Rollback: additive. Roll the Worker back, then
-- DROP TABLE IF EXISTS paper_trend_days; DROP TABLE IF EXISTS paper_decks;
-- See docs/decisions/migration-rollback.md.
CREATE TABLE IF NOT EXISTS paper_trend_days (
  paper_id TEXT NOT NULL,
  day TEXT NOT NULL,
  score REAL NOT NULL,
  rank INTEGER NOT NULL,
  PRIMARY KEY (paper_id, day)
);
CREATE INDEX IF NOT EXISTS idx_paper_trend_days_day ON paper_trend_days(day, rank);

CREATE TABLE IF NOT EXISTS paper_decks (
  paper_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  deck TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  reject_reason TEXT,
  model TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (paper_id, lang)
);
