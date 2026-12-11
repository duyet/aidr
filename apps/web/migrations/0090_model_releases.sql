-- One row per model a model-listing API announced: Hugging Face repos from the
-- hfmodels and hftrending sources, OpenRouter listings from the openrouter
-- source. Every spec column is a value that API returned (ALGORITHM.md, "Model
-- releases"); NULL means the API did not say. Written by the model-releases
-- ingest step with an idempotent upsert, read by /models, /api/models and
-- /models.xml. Stories are not stored here: a release links to the item whose
-- url is weights_url or api_url, and through items.duplicate_of to its story.
-- Times are epoch seconds, like items.published_at.
CREATE TABLE IF NOT EXISTS model_releases (
  -- hf:<org>/<repo> lowercased, or openrouter:<id>.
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
  CHECK (weights_url IS NOT NULL OR api_url IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_model_releases_released ON model_releases(released_at DESC);
