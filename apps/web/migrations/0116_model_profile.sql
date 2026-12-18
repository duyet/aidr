-- What a model listing states about the model itself, beyond the specs in
-- 0090: a short description and a reasoning level (worker/model-releases/facts.ts,
-- ALGORITHM.md §8b). description is the listing's own text, clipped, never a
-- generated summary. reasoning is a closed level the listing puts on the name
-- (`(High)`, `(Low)`); NULL when it states none. A later run fills a NULL and
-- does not wipe a value already stored.
-- Rollback: additive, so older code ignores the columns; to remove them,
-- ALTER TABLE model_releases DROP COLUMN description and DROP COLUMN reasoning
-- (one statement each). The next ingest reads them from the listings again.
ALTER TABLE model_releases ADD COLUMN description TEXT;
ALTER TABLE model_releases ADD COLUMN reasoning TEXT;
