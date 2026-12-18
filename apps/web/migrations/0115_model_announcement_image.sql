-- The picture on a model's official announcement: the og:image of
-- announcement_url, read once by the model-announcements ingest step
-- (worker/model-releases/announcements.ts). The column is that image URL
-- and nothing else. NULL means none is stored yet: no announcement, the
-- page had no og:image, or the fetch failed. A later run tries again only
-- while it is NULL, and does not write the row when the URL is unchanged.
-- Rollback: additive, so older code ignores the column; to remove it,
-- ALTER TABLE model_releases DROP COLUMN announcement_image_url. The values
-- are read again from the announcement pages on a later ingest run.
ALTER TABLE model_releases ADD COLUMN announcement_image_url TEXT;
