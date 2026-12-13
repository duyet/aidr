-- Model release history (ALGORITHM.md, "Model releases"): rows backfilled
-- from Epoch AI's "AI models" dataset (CC BY 4.0) next to the ones the
-- listing APIs announce, and the two flags the timeline filters on.
--
-- A history row often has neither Hugging Face weights nor an OpenRouter
-- listing, only the lab's announcement, so the CHECK must also accept
-- source_url. SQLite cannot change a CHECK in place: the table is rebuilt.
-- No foreign key points at model_releases (paper_models.model_key is a plain
-- value), so the rebuild drops nothing.
--   source_url   the lab's announcement or paper the history source links.
--   open_weights 1 or 0 when the history source says whether weights are
--                out, NULL when it does not; kind is open-weight when
--                weights_url is set or this is 1.
--   base_model   the model of ANOTHER organization this one was trained
--                from (fine-tune, merge, distillation). NULL means upstream:
--                an original release by the lab that trained it.
--   notable      1 when the history source marks the model notable (Epoch's
--                notability criteria or frontier flag). Never lowered.
--   flagship     1 when the model is its lab's top line (model-releases/
--                lines.ts), computed at write time and by the backfill's
--                reclassify pass, never at request time.
-- Rollback: the rebuilt table holds every old column, so older code reads it
-- unchanged. To undo the shape, rebuild it again without the new columns.
CREATE TABLE model_releases_next (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  family TEXT NOT NULL,
  org TEXT NOT NULL,
  released_at INTEGER NOT NULL,
  weights_url TEXT,
  api_url TEXT,
  license TEXT,
  params INTEGER,
  context_tokens INTEGER,
  price_in_per_m REAL,
  price_out_per_m REAL,
  task TEXT,
  first_seen_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  benchmarks TEXT,
  source_url TEXT,
  open_weights INTEGER,
  base_model TEXT,
  notable INTEGER NOT NULL DEFAULT 0,
  flagship INTEGER NOT NULL DEFAULT 0,
  CHECK (weights_url IS NOT NULL OR api_url IS NOT NULL OR source_url IS NOT NULL)
);
INSERT INTO model_releases_next (
  key, name, family, org, released_at, weights_url, api_url, license, params,
  context_tokens, price_in_per_m, price_out_per_m, task, first_seen_at,
  updated_at, benchmarks
)
SELECT key, name, family, org, released_at, weights_url, api_url, license,
       params, context_tokens, price_in_per_m, price_out_per_m, task,
       first_seen_at, updated_at, benchmarks
FROM model_releases;
DROP TABLE model_releases;
ALTER TABLE model_releases_next RENAME TO model_releases;
CREATE INDEX IF NOT EXISTS idx_model_releases_released ON model_releases(released_at DESC);
CREATE INDEX IF NOT EXISTS idx_model_releases_flagship ON model_releases(flagship, released_at DESC);
