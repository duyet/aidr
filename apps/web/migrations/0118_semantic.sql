-- Embeddings (ALGORITHM.md "Semantic matching", worker/semantic/). The vectors
-- live in Vectorize; D1 keeps the daily caps, what is indexed, and what the
-- shadow run would have done. Every table stays empty while the SEMANTIC_*
-- vars are "off".

-- semantic_usage: units spent per UTC day (Workers AI resets its free
-- allocation at 00:00 UTC). `kind` is texts, queries or search.
CREATE TABLE IF NOT EXISTS semantic_usage (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (day, kind)
);

-- story_vectors: one row per story stored in Vectorize. `related_at` is set
-- once the similar step has looked the story up.
CREATE TABLE IF NOT EXISTS story_vectors (
  item_id TEXT PRIMARY KEY,
  published_at INTEGER NOT NULL,
  model TEXT NOT NULL,
  embedded_at INTEGER NOT NULL,
  related_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_story_vectors_published
  ON story_vectors (published_at);

-- semantic_pairs: a new item, its nearest stories, the score, the verdict by
-- score, and whether the pipeline merged the pair (`merged`). `llm_model` is
-- NULL when no model judged the item, so `merged` = 0 is then no evidence.
-- `score` is NULL for a pair the pipeline merged and the search did not return.
CREATE TABLE IF NOT EXISTS semantic_pairs (
  item_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  other_kind TEXT NOT NULL CHECK (other_kind IN ('new', 'existing')),
  score REAL,
  verdict TEXT NOT NULL,
  merged INTEGER NOT NULL,
  llm_model TEXT,
  mode TEXT NOT NULL,
  complete INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, other_id)
);
CREATE INDEX IF NOT EXISTS idx_semantic_pairs_created
  ON semantic_pairs (created_at);

-- story_similar: related stories found by embedding. Kept apart from
-- story_related, whose CHECK lists its three reasons, so switching the flag
-- off hides every row at once.
CREATE TABLE IF NOT EXISTS story_similar (
  item_id TEXT NOT NULL,
  related_id TEXT NOT NULL,
  score REAL NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, related_id)
);
CREATE INDEX IF NOT EXISTS idx_story_similar_created
  ON story_similar (created_at);

-- semantic_searches: result ids of recent searches, so a repeated search costs
-- nothing. The key is a hash; the words are never stored.
CREATE TABLE IF NOT EXISTS semantic_searches (
  query_hash TEXT PRIMARY KEY,
  ids TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
