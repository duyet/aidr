-- The official announcement of a model: the lab's own release post (its blog,
-- news page or docs), filled at ingest by worker/model-releases/announcements.ts
-- so /api/models and /models can link it without a lookup per request.
-- It is the stored source_url when that URL is on the model's own lab's
-- official hosts, else the earliest stored item on those hosts whose title
-- names the model. NULL means none was found yet; a later run tries again.
-- Rollback: additive, so older code ignores the column; to remove it,
-- ALTER TABLE model_releases DROP COLUMN announcement_url. The values are found
-- again on the next ingest run.
ALTER TABLE model_releases ADD COLUMN announcement_url TEXT;
