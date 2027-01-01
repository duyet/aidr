-- Story cards (ALGORITHM.md §10a): what the brief shows for one story, one row
-- per story and language. `facts` is a JSON array of {value, label}, at most 4.
-- A card is written once: a row with a headline is never written again, not
-- when the source or the brief changes. `headline` is NULL when the answer was
-- tried and rejected (`reject_reason`); only such a row is tried again, until
-- `attempts` is 3. `created_at` is in milliseconds. Neither language ever holds
-- the other.
CREATE TABLE IF NOT EXISTS story_cards (
  item_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'vi')),
  headline TEXT,
  summary TEXT,
  more TEXT,
  facts TEXT,
  prompt_version INTEGER NOT NULL,
  model TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  reject_reason TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, lang)
);
