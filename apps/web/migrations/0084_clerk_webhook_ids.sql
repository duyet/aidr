-- Replay guard for the Clerk webhook (B5).
-- clerk_webhook_ids: svix-id of every delivery already applied, pruned after a
-- short retention, so a redelivered event is acknowledged without a second write.
-- clerk_users.source_updated_at: the payload's own data.updated_at, so a late
-- retry of an older event cannot overwrite newer email / verification state.
CREATE TABLE IF NOT EXISTS clerk_webhook_ids (
  svix_id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clerk_webhook_ids_received
  ON clerk_webhook_ids (received_at);

ALTER TABLE clerk_users ADD COLUMN source_updated_at INTEGER;
