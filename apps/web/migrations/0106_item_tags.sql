-- Typed content tags (plans/content-tags-2026-12.md, ALGORITHM.md "Content
-- tags"). One row per story, facet and value; the value is from the closed
-- vocabulary in src/lib/tag-facets.ts.
--   facet       entity, kind, modality, topic, audience or region.
--   source      registry (headline matched against the lab and model
--               registries), rule (source, category or headline rule) or
--               scorer (the score call's answer, at confidence or above 0.5).
--   confidence  1 for registry and rule rows, the scorer's probability else.
--   day         the story's ingest day (UTC, from items.fetched_at), so facet
--               counts and trend velocity read one index range.
-- items.tags stays the compatibility label list until every reader moves.
-- Rollback: additive. Roll the Worker back, then DROP TABLE item_tags. See
-- docs/decisions/migration-rollback.md.
CREATE TABLE IF NOT EXISTS item_tags (
  item_id TEXT NOT NULL,
  facet TEXT NOT NULL
    CHECK (facet IN ('entity', 'kind', 'modality', 'topic', 'audience', 'region')),
  value TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('registry', 'rule', 'scorer')),
  confidence REAL NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (item_id, facet, value)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS idx_item_tags_facet_day
  ON item_tags (facet, value, day);
CREATE INDEX IF NOT EXISTS idx_item_tags_day
  ON item_tags (day, facet);
