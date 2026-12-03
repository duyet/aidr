-- /api/feed reads recent sent Telegram posts on every request. The primary
-- key (channel, item_id) cannot serve a posted_at sort, so the query scanned
-- and sorted the whole never-pruned table.
CREATE INDEX IF NOT EXISTS idx_notifications_channel_posted
  ON notifications(channel, status, posted_at DESC);
