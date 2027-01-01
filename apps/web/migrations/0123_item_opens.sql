-- Human story opens, and daily page-view totals by type and class.
-- Nothing here is copied from item_reads. Those rows were never checked for
-- a person, a bot, or neither, so the public number starts the day this ships.
-- The Worker writes the class only after the item_reads upsert changes a
-- row. There is no trigger: a trigger cannot tell the three classes apart.

CREATE TABLE IF NOT EXISTS item_opens (
  item_id TEXT PRIMARY KEY,
  opens INTEGER NOT NULL CHECK (opens > 0)
);

CREATE TABLE IF NOT EXISTS item_open_classes (
  item_id TEXT NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('human', 'bot', 'unsure')),
  opens INTEGER NOT NULL CHECK (opens >= 0),
  PRIMARY KEY (item_id, class)
);

CREATE TABLE IF NOT EXISTS page_views (
  date TEXT NOT NULL,
  page_type TEXT NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('human', 'bot', 'unsure')),
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (date, page_type, class)
);
