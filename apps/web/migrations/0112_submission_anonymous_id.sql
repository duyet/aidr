-- Anonymous install id for a story suggestion sent without a Clerk session.
-- The iPhone app creates a UUID once, keeps it on the device, and sends it as
-- anonymous_id on POST /api/contribute. user_id stays null until a later
-- signed-in post with the same anonymous_id sets user_id on those rows.
-- Rollback: drop the index, then
-- ALTER TABLE submissions DROP COLUMN anonymous_id;
-- See docs/decisions/migration-rollback.md.
ALTER TABLE submissions ADD COLUMN anonymous_id TEXT;
CREATE INDEX IF NOT EXISTS idx_submissions_anonymous_id
  ON submissions (anonymous_id);
