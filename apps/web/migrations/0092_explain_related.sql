-- Explain and More on this (ALGORITHM.md §10f and §10g, plans/ios-explain-phase2.md).
--
-- story_explain: prepared Explain text, one row per story and language, written
-- by the ingest `explain` step from that language's own title and summary. `body`
-- is a JSON StoryExplain ({simple, why, terms[]}), or NULL when the model's
-- answer was tried and rejected (`reject_reason`). `input_hash` ties the row to
-- the prompt version, title and summary it was written from; a changed summary
-- is written again. The API serves rows only while EXPLAIN_ENABLED = "1".
-- Neither language ever holds the other.
CREATE TABLE IF NOT EXISTS story_explain (
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  body TEXT,
  input_hash TEXT NOT NULL,
  model TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  reject_reason TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, lang)
);

-- story_related: More on this. Up to 8 rows kept per story; the API serves the
-- best 4. Written by the `related` step (no LLM). `org` is the company name,
-- only for same_company.
CREATE TABLE IF NOT EXISTS story_related (
  item_id TEXT NOT NULL,
  related_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('follow_up', 'same_field', 'same_company')),
  org TEXT,
  score REAL NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, related_id)
);
CREATE INDEX IF NOT EXISTS idx_story_related_item ON story_related (item_id, score DESC);

-- story_related_checked: a story the related step has matched once, so a story
-- with no match is not read again every run.
CREATE TABLE IF NOT EXISTS story_related_checked (
  item_id TEXT PRIMARY KEY,
  checked_at INTEGER NOT NULL
);

-- explain_reports: "this answer is wrong" from the app. Ids and labels only,
-- never the answer text. One row per device (ip_hash) and answer.
CREATE TABLE IF NOT EXISTS explain_reports (
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  kind TEXT NOT NULL CHECK (kind IN ('simple', 'why', 'terms')),
  provenance TEXT NOT NULL CHECK (provenance IN ('prepared', 'on_device')),
  ip_hash TEXT NOT NULL,
  app_version TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, lang, kind, provenance, ip_hash)
);
