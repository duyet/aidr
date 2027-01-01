-- Opens of a story by a person, and daily page-view totals by type and class.
-- Nothing is copied from item_reads: those rows were never checked for a
-- person, so the public number starts the day this ships.
-- The classes are columns, so one UPDATE moves an unsure open to a person.

CREATE TABLE IF NOT EXISTS item_opens (
  item_id TEXT PRIMARY KEY,
  opens INTEGER NOT NULL DEFAULT 0 CHECK (opens >= 0),
  unsure INTEGER NOT NULL DEFAULT 0 CHECK (unsure >= 0)
);

CREATE TABLE IF NOT EXISTS page_views (
  date TEXT NOT NULL,
  page_type TEXT NOT NULL,
  human INTEGER NOT NULL DEFAULT 0 CHECK (human >= 0),
  bot INTEGER NOT NULL DEFAULT 0 CHECK (bot >= 0),
  unsure INTEGER NOT NULL DEFAULT 0 CHECK (unsure >= 0),
  PRIMARY KEY (date, page_type)
);
