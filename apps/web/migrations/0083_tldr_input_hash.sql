-- `tldr_snapshots.input_hash`: sha256 of everything the TL;DR prompt embeds
-- (items, model chain, prompt version, glossary) for the row's bullets.
-- `input_attempts`: model calls spent on that same hash, so an unchanged
-- input is not re-sent and a degraded one retries a bounded number of times.
-- NULL / 0 = written before these columns.
ALTER TABLE tldr_snapshots ADD COLUMN input_hash TEXT;
ALTER TABLE tldr_snapshots ADD COLUMN input_attempts INTEGER NOT NULL DEFAULT 0;
