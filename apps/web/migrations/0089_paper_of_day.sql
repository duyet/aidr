-- Paper of the day (ALGORITHM.md §10e, worker/paper-of-day.ts): one research
-- paper per audience date, picked by the ingest `paper` step from the paper
-- stories already stored, with a structured explainer per language.
--
-- `date` is the day the pick is published (YYYY-MM-DD); its window is the
-- UTC day before. `item_id` is the canonical story. `paper_id` is the arXiv
-- id when the story links one. `abstract` is the exact text the explainer
-- was grounded on (arXiv metadata, CC0). `signals` is the JSON the pick was
-- scored on, frozen at pick time. `explainer_en` / `explainer_vi` hold a
-- JSON {tldr, problem, idea, steps[], result, limits}, or NULL when that
-- language is not written yet; neither ever holds the other language.
-- Once a row exists its paper never changes; only a NULL explainer is
-- retried. Nothing is seeded here.
CREATE TABLE IF NOT EXISTS paper_of_day (
  date TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  paper_id TEXT,
  title TEXT NOT NULL,
  authors TEXT NOT NULL DEFAULT '[]',
  paper_url TEXT NOT NULL,
  abstract TEXT NOT NULL,
  signals TEXT NOT NULL DEFAULT '{}',
  explainer_en TEXT,
  explainer_vi TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
