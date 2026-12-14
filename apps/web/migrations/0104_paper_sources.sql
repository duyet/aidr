-- Paper dossier (plans/paper-analyzer-2026-12/DESIGN.md §5 and §6, unit 3): one
-- row per (paper, source kind, url) that a public source said something about.
-- The ingest `paper-dossier` step writes it with one idempotent upsert that
-- skips a row whose facts, via and status did not change; the deck step reads
-- it instead of the web. `facts` is the PaperSource variant as JSON
-- (src/lib/paper-source.ts). The arXiv full text is never stored: its row keeps
-- the url, a hash, the size and the section headings.
--
-- `papers.dossier_at` is the last sweep (NULL: never) and `papers.dossier_due`
-- the next one (NULL once the dossier is frozen after the 72 hour sweep, or
-- while the paper has not been swept). Times are epoch seconds.
-- Rollback: additive, so older code ignores the table and both columns. To
-- remove them: DROP TABLE paper_sources; DROP INDEX idx_papers_dossier_due;
-- DROP INDEX idx_papers_listed;
-- ALTER TABLE papers DROP COLUMN dossier_due; ALTER TABLE papers DROP COLUMN
-- dossier_at. The rows are rebuilt by the next sweeps.
CREATE TABLE IF NOT EXISTS paper_sources (
  paper_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  url TEXT NOT NULL,
  via TEXT NOT NULL,
  status INTEGER NOT NULL,
  facts TEXT NOT NULL DEFAULT '{}',
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (paper_id, kind, url)
);
ALTER TABLE papers ADD COLUMN dossier_at INTEGER;
ALTER TABLE papers ADD COLUMN dossier_due INTEGER;
-- The 14-day window of the trend ranking filters on listed_on: 1,316 of the 4,093
-- rows on 2026-12-14, read by a full scan four times a run without this index.
CREATE INDEX IF NOT EXISTS idx_papers_listed ON papers(listed_on DESC, upvotes DESC);
CREATE INDEX IF NOT EXISTS idx_papers_dossier_due ON papers(dossier_due) WHERE dossier_due IS NOT NULL;
