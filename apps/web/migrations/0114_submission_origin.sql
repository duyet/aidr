-- Where a story suggestion came from. `origin` is a dotted path, not a
-- fixed list: `ios.app`, `ios.share`, `web`, `email`, `email.forward`.
-- A new surface is a new path under the same prefix. No further migration.
-- `origin_detail` is JSON the server writes (client, version, mailbox,
-- from_domain). Rollback: drop the index, then
-- ALTER TABLE submissions DROP COLUMN origin_detail;
-- ALTER TABLE submissions DROP COLUMN origin;
-- See docs/decisions/migration-rollback.md.
ALTER TABLE submissions ADD COLUMN origin TEXT NOT NULL DEFAULT '';
ALTER TABLE submissions ADD COLUMN origin_detail TEXT;
CREATE INDEX IF NOT EXISTS idx_submissions_origin ON submissions (origin);
