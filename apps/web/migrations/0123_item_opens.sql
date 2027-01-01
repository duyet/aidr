-- All-time story opens, one row per story that has been opened. The feed
-- reads this row (and the rows of stories merged into it) instead of summing
-- every day of item_reads.
--
-- Triggers, not a second statement in the Worker: for a few minutes after
-- this migration the previous Worker is still serving, and it only upserts
-- item_reads. The trigger keeps this table in step. A capped upsert changes
-- no row, so its trigger does not run and the total does not move.
-- Opens stay on the story that was opened. A later merge is added at read
-- time, so unmerge does not have to split a number that was moved.
CREATE TABLE IF NOT EXISTS item_opens (
  item_id TEXT PRIMARY KEY,
  opens INTEGER NOT NULL CHECK (opens > 0)
);

CREATE TRIGGER IF NOT EXISTS item_opens_on_insert
AFTER INSERT ON item_reads
WHEN NEW.kind = 'open' AND NEW.count > 0
BEGIN
  INSERT INTO item_opens (item_id, opens) VALUES (NEW.item_id, NEW.count)
  ON CONFLICT(item_id) DO UPDATE SET opens = opens + NEW.count;
END;

CREATE TRIGGER IF NOT EXISTS item_opens_on_update
AFTER UPDATE OF count ON item_reads
WHEN NEW.kind = 'open' AND NEW.count > OLD.count
BEGIN
  INSERT INTO item_opens (item_id, opens)
  VALUES (NEW.item_id, NEW.count - OLD.count)
  ON CONFLICT(item_id) DO UPDATE SET
    opens = opens + (NEW.count - OLD.count);
END;

-- Replace on conflict so a write that landed after the trigger existed is
-- not added twice if this statement is re-applied.
INSERT INTO item_opens (item_id, opens)
SELECT item_id, SUM(count)
FROM item_reads
WHERE kind = 'open'
GROUP BY item_id
HAVING SUM(count) > 0
ON CONFLICT(item_id) DO UPDATE SET opens = excluded.opens;
