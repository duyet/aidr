-- Paper catalog (ALGORITHM.md §10e "Paper catalog", worker/papers/): one row
-- per arXiv paper a paper-listing source named, kept off the news feed. The
-- ingest `papers` step and the admin backfill write it with one idempotent
-- upsert; /api/papers reads it. Sources: Hugging Face Daily Papers (by date,
-- and its trending list, which paperswithcode.com now redirects to) and the
-- rss.arxiv.org listing of cs.AI, cs.CL, cs.LG and cs.CV.
--
-- `paper_id` is the arXiv id without a version. Dates are YYYY-MM-DD (UTC),
-- times epoch seconds. `listed_on` is the earliest date any source listed
-- the paper; `hf_listed_on` the Daily Papers date (NULL when Hugging Face
-- never listed it); `arxiv_listed_on` the arXiv announcement date of a new
-- or cross-listed paper. `upvotes` only grows. `trending_at` is the hour the
-- paper was last on the trending list, `trending_rank` its place on it. No abstract is stored: pages link to
-- arxiv.org.
CREATE TABLE IF NOT EXISTS papers (
  paper_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  authors TEXT NOT NULL DEFAULT '[]',
  listed_on TEXT NOT NULL,
  hf_listed_on TEXT,
  upvotes INTEGER NOT NULL DEFAULT 0,
  trending_at INTEGER,
  trending_rank INTEGER,
  arxiv_listed_on TEXT,
  first_seen_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_papers_hf_listed ON papers(hf_listed_on DESC, upvotes DESC) WHERE hf_listed_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_papers_trending ON papers(trending_at DESC) WHERE trending_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_papers_arxiv_listed ON papers(arxiv_listed_on) WHERE arxiv_listed_on IS NOT NULL;

-- A stored item whose link, key-source link or summary names the paper
-- (arxiv.org/abs|pdf|html/<id>, huggingface.co/papers/<id>, "arXiv:<id>").
-- Readers resolve the item to its published story through duplicate_of.
CREATE TABLE IF NOT EXISTS paper_stories (
  paper_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  PRIMARY KEY (paper_id, item_id)
);

-- A model_releases row whose Hugging Face tags cite the paper (arxiv:<id>).
CREATE TABLE IF NOT EXISTS paper_models (
  paper_id TEXT NOT NULL,
  model_key TEXT NOT NULL,
  PRIMARY KEY (paper_id, model_key)
);
