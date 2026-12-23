-- Indexes for reads that walked a whole table to return a few rows. Each items
-- index is partial and holds only the rows its query can return (most hold
-- none), so an ordinary story write adds no index row.
-- The columns start with status, as in idx_items_status_published_at, so the
-- planner sees an equal match and takes the smaller index. A partial index is
-- used only when the query repeats its condition word for
-- word: worker/__tests__/read-cost.d1.test.ts fails when one drifts.

-- MODEL_X_POSTS_SQL (src/lib/model-releases.ts): X posts near a model release.
CREATE INDEX IF NOT EXISTS idx_items_x_posts ON items (status, published_at DESC)
WHERE (
    url LIKE 'https://x.com/%/status/%'
    OR url LIKE 'https://twitter.com/%/status/%'
    OR url LIKE 'https://www.x.com/%/status/%'
    OR url LIKE 'https://www.twitter.com/%/status/%'
    OR url LIKE 'https://mobile.x.com/%/status/%'
    OR url LIKE 'https://mobile.twitter.com/%/status/%'
  );

-- The backfill work queues every ingest run reads (worker/backfill.ts,
-- worker/en-summary.ts, worker/translation-qa.ts).
CREATE INDEX IF NOT EXISTS idx_items_queue_score ON items (status, published_at DESC)
WHERE status = 'published' AND llm_relevance IS NULL;

CREATE INDEX IF NOT EXISTS idx_items_queue_media ON items (status, published_at DESC)
WHERE status = 'published'
  AND media_manifest IN ('', '[]');

CREATE INDEX IF NOT EXISTS idx_items_queue_summary ON items (status, published_at DESC)
WHERE status = 'published' AND (
    summary IS NULL OR summary = ''
    OR rtrim(summary) LIKE '%…' OR rtrim(summary) LIKE '%...'
    OR rtrim(summary) LIKE '%[…]' OR rtrim(summary) LIKE '%[...]'
    OR summary LIKE '%Read more%' OR summary LIKE '%Continue reading%'
  ) AND summary_checked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_items_queue_en_summary
  ON items (status, source_lang, published_at DESC)
WHERE status = 'published' AND source_lang = 'en'
  AND (summary_en IS NULL OR summary_en_revision IS NOT source_revision);

CREATE INDEX IF NOT EXISTS idx_items_empty_en_summary ON items (status, published_at DESC)
WHERE status = 'published' AND source_lang = 'en' AND summary_en = '';

CREATE INDEX IF NOT EXISTS idx_items_vi_source ON items (status, published_at DESC)
WHERE status = 'published' AND source_lang = 'vi';

-- getModelDetail (src/lib/model-detail.ts): every row of one organization.
CREATE INDEX IF NOT EXISTS idx_model_releases_org
  ON model_releases (org, name, released_at);
