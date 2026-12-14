-- Benchmark scores per model, from several sources (ALGORITHM.md, "Model
-- releases", "Benchmarks"). Replaces model_releases.benchmarks, which held
-- only what a model's own Hugging Face card states.
--   model_benchmarks       the scores the Models pages and the API read.
--                          release_id is model_releases.key. source is
--                          'card' (the model's own card), 'epoch' (Epoch AI's
--                          benchmark hub, CC BY 4.0) or 'aa' (Artificial
--                          Analysis, only while AA_API_KEY is set). as_of is
--                          the day the source measured or published the
--                          number, never the day it was fetched. source_model
--                          is the source's own name for the model; NULL for a
--                          card. cost is the USD the source spent per task for
--                          that score, when it says (ARC-AGI-2), for the
--                          score-versus-cost chart; NULL otherwise.
--   benchmark_source_rows  every row a leaderboard source gave, matched to a
--                          stored model or not (matches = 0 is the audit of
--                          what did not match), so a rematch needs no refetch.
--   benchmark_sync         when each source was last downloaded and what the
--                          run found; the ingest step refreshes a source at
--                          most once a day.
-- Rollback: first ALTER TABLE model_releases ADD COLUMN benchmarks TEXT (the
-- code before this migration reads and writes it), then roll the Worker back,
-- then drop the three tables. See docs/decisions/migration-rollback.md.
CREATE TABLE IF NOT EXISTS model_benchmarks (
  release_id TEXT NOT NULL,
  benchmark TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('card', 'epoch', 'aa')),
  value REAL NOT NULL,
  as_of TEXT NOT NULL,
  url TEXT,
  source_model TEXT,
  cost REAL,
  PRIMARY KEY (release_id, benchmark, source)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_model_benchmarks_board
  ON model_benchmarks(benchmark, source, value);

CREATE TABLE IF NOT EXISTS benchmark_source_rows (
  source TEXT NOT NULL CHECK (source IN ('epoch', 'aa')),
  benchmark TEXT NOT NULL,
  source_model TEXT NOT NULL,
  source_org TEXT NOT NULL,
  value REAL NOT NULL,
  as_of TEXT NOT NULL,
  url TEXT,
  variant TEXT NOT NULL,
  cost REAL,
  matches INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source, benchmark, source_model, source_org)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS benchmark_sync (
  source TEXT PRIMARY KEY CHECK (source IN ('epoch', 'aa')),
  fetched_at INTEGER NOT NULL,
  source_rows INTEGER NOT NULL,
  matched_models INTEGER NOT NULL,
  unmatched_models INTEGER NOT NULL
);

-- Production held no card benchmark when this was written (2026-12-14), so
-- nothing is copied; the ingest step writes card scores again from the card.
ALTER TABLE model_releases DROP COLUMN benchmarks;
