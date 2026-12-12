-- Summary lengths (ALGORITHM.md §9c, plans/length-ratings-feedback-2026-12.md).
--
-- story_summaries: the two generated versions of a story's card summary, one
-- row per story, language and length. The third length, short, stays in
-- items.summary_en and translations.summary. `body` is NULL when the answer was
-- tried and rejected (`reject_reason`). `input_hash` ties the row to the prompt
-- version, title, short summary and source revision it was written from, and for
-- Vietnamese to the English versions it was written from; a changed input is
-- written again. `repaired_at` and `hidden_at` are for the report repair step
-- that comes later. The API serves rows only while SUMMARY_LENGTHS_ENABLED = "1".
-- Neither language ever holds the other.
CREATE TABLE IF NOT EXISTS story_summaries (
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  length TEXT NOT NULL CHECK (length IN ('very_short', 'medium')),
  body TEXT,
  input_hash TEXT NOT NULL,
  prompt_version INTEGER NOT NULL,
  model TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  reject_reason TEXT,
  repaired_at INTEGER,
  hidden_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, lang, length)
);
