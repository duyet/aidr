-- Paper thumbnails (ALGORITHM.md §10e "Paper thumbnails"): the picture a paper
-- wears on /papers, its page and the apps. `thumbnail_url` is the source
-- address the proxy (/api/paper-thumb/:id) fetches once and keeps in R2: the
-- paper's first figure on its arXiv HTML page, else Hugging Face's social card
-- of the paper, else its code repo's social preview. `thumbnail_source` says
-- which ('figure', 'hf', 'repo'); a sweep never replaces a better source with
-- a worse one. `thumbnail_at` is the last time a sweep looked, epoch seconds,
-- so a paper with no picture is retried every 6 hours for 3 days and no more.
-- NULL `thumbnail_url` means the clients draw a tile from the title's initials.
-- Rollback: additive, so older code ignores all three columns. To remove
-- them: ALTER TABLE papers DROP COLUMN thumbnail_at; ALTER TABLE papers DROP
-- COLUMN thumbnail_source; ALTER TABLE papers DROP COLUMN thumbnail_url. The
-- values are rebuilt by the next sweeps and by scripts/paper-thumbnails.ts.
ALTER TABLE papers ADD COLUMN thumbnail_url TEXT;
ALTER TABLE papers ADD COLUMN thumbnail_source TEXT;
ALTER TABLE papers ADD COLUMN thumbnail_at INTEGER;
