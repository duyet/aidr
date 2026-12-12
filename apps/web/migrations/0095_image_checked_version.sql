-- The picture-finder version `backfill-content` last ran on this story.
-- NULL means never. The retry leg selects recent imageless published stories
-- whose value is below IMAGE_FINDER_VERSION (worker/backfill.ts), so a story
-- whose finder failed at enrich time is retried once per finder version, not
-- on every 30-minute run.
ALTER TABLE items ADD COLUMN image_checked_version INTEGER;
