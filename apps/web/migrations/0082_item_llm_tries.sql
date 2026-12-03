-- One ledger of LLM attempts per item and backfill kind. The translate,
-- English-summary and score backfills read it to stop re-sending a row the
-- chain keeps failing on: at the cap the row waits out a cooldown.
CREATE TABLE IF NOT EXISTS item_llm_tries (
  item_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  last_try_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, kind)
);
