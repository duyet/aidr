# Rollback and recovery notes: all migrations

D1 migrations here only move forward: `pnpm --filter @aidr/web d1:migrate`
applies files in order and records each one in the `d1_migrations` ledger.
There is no down script. This page says how to undo each migration by hand,
and when to restore from Time Travel instead.

Most migrations are additive and idempotent, so the default answer is: roll
the Worker code back, leave the schema alone. Old code ignores the extra
table, column and rows. Only run the SQL below if the schema itself must go.
Migrations that rewrite or overwrite data say so in their entry.

Run SQL with `pnpm exec wrangler d1 execute aidr --remote --command "..."`.
Take a bookmark first: `pnpm exec wrangler d1 time-travel info aidr`, and note
the timestamp. Test the statement on a local D1 (`--local`) before production.

## 0027_source_registry.sql

- Change: `INSERT OR IGNORE` of the whole source catalog into `sources`. It
  only creates rows that were missing. Five rows are new in this migration:
  `vnexpress-tech`, `techcrunch-ai`, `theverge-ai`, `arstechnica-ai`,
  `wired-ai`. The other rows already existed from earlier migrations.
- Risk: those five sources start fetching on the next ingest run and their
  items enter ranking, email and Telegram.
- Rollback (preferred, keeps history): switch them off. Ingest respects the
  `enabled` flag and the seed never turns it back on.
  `UPDATE sources SET enabled = 0 WHERE id IN ('vnexpress-tech','techcrunch-ai','theverge-ai','arstechnica-ai','wired-ai');`
- Rollback (full): delete the rows only if no item references them.
  `SELECT COUNT(*) FROM items WHERE source_id IN (...);` must be 0,
  otherwise use the disable statement. Then `DELETE FROM sources WHERE id IN (...);`
- Note: the runtime seed (`worker/sources/seed.ts`) upserts from
  `worker/sources/catalog.ts` before migrations apply. Deleting a row that is
  still in the catalog only lasts until the next ingest. Remove it from the
  catalog in the same change.
- Bad items already published: set `items.status` back to a non-published
  value for rows with the affected `source_id`; do not delete them, ranking history and
  `tldr_snapshots` point at them.

## 0028_ga4_insights.sql

- Change: new table `ga4_insights` (one row, id `current`) and one index.
  Written by the GA4 sync (once per 24h, plus `POST /api/admin/ga4-sync`),
  read by `GET /api/system/audience`.
- Risk: none for the pipeline. The table is a cache of Google's numbers.
- Rollback: `DROP INDEX IF EXISTS idx_ga4_insights_fetched_at; DROP TABLE IF EXISTS ga4_insights;`
  Roll the Worker back first, or the sync will fail every day and the Audience
  tab will show "Unavailable". Data is rebuilt by the next sync, so there is
  nothing to restore.

## 0029_subscriber_mail_format.sql

- Change: `ALTER TABLE subscribers ADD COLUMN mail_format TEXT NOT NULL DEFAULT 'design'`.
  No runtime code adds the column; only this migration does.
- Risk: dropping the column loses each subscriber's text-vs-designed choice.
  Any code still selecting `mail_format` errors on a missing column.
- Rollback: not needed for a code rollback; old code never reads the column.
  If it must go: export first
  `SELECT id, mail_format FROM subscribers WHERE mail_format <> 'design';`
  then `ALTER TABLE subscribers DROP COLUMN mail_format;`.
  Nothing recreates the column at runtime, so the drop stays dropped.
- Re-applying: if the ledger row is removed and the migration re-runs, it fails
  with "duplicate column name". Treat that as already applied and re-insert the
  ledger row rather than dropping the column.

## 0030_arxiv_source.sql

- Change: upsert of one source row, `arxiv-research`
  (rss.arxiv.org, keyword filter, `maxItems` 6). The conflict clause never
  touches `enabled`.
- Risk: research items enter ranking. The flood gate is the row config
  (`keywordFilter`, `maxItems`); `worker/__tests__/arxiv-flood-gate.test.ts`
  covers it.
- Rollback (preferred): `UPDATE sources SET enabled = 0 WHERE id = 'arxiv-research';`
- Rollback (full): same `items.source_id` check as 0027, then
  `DELETE FROM sources WHERE id = 'arxiv-research';`, and remove `ARXIV_SOURCE`
  from the catalog so the seed does not recreate it.
- To narrow instead of remove: edit `config` (lower `maxItems`) with an
  `UPDATE`; the next seed run rewrites config from the catalog, so change the
  catalog too.

## 0031_jev_panel_verdicts.sql

- Change: new table `jev_panel_verdicts` (audit rows for the JEV panel, one
  per run, subject and idempotency key) and two indexes. Written by
  `worker/jev-panel/audit.ts` only when the panel is enabled; the write is
  best effort and never changes a scoring or review outcome.
- Risk: none for the pipeline. Dropping the table loses the audit trail and
  any operator override (`override_decision`, `override_note`) stored on it.
  The admin verdict list and override endpoint error while the table is gone.
- Rollback: turn the panel off first (`JEV_PANEL_ENABLED` unset or `0`), roll
  the Worker back, then if the table must go, export it
  (`SELECT * FROM jev_panel_verdicts;`) and run
  `DROP INDEX IF EXISTS idx_jev_panel_verdicts_created; DROP INDEX IF EXISTS idx_jev_panel_verdicts_subject; DROP TABLE IF EXISTS jev_panel_verdicts;`
- Re-applying: `CREATE ... IF NOT EXISTS`, safe to run again.

## 0032_community_source_ranges.sql

- Change: upsert of two source rows, `hn` and `lobsters`. On conflict it
  overwrites `name`, `type` and `config` (never `enabled`). `hn` gains
  `popularMinPoints` 40 and a shorter `query`; `lobsters` gains `filteredTags`.
  The rows mirror `REGISTRY_0032` in `worker/sources/catalog.ts`.
- Risk: this is an overwrite, not an addition. The earlier `config` of both
  rows is gone, and more stories can enter ranking from the wider ranges.
- Rollback (preferred): put the old config back with an `UPDATE`. `hn` was the
  long query set by 0017:
  `UPDATE sources SET config = '{"query":"AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic OR DeepSeek OR Qwen OR Mistral OR Llama OR Grok OR Cursor OR Copilot OR Nvidia OR HuggingFace OR ollama OR vLLM OR MCP OR agentic OR OpenRouter"}' WHERE id = 'hn';`
  `lobsters` was tags only:
  `UPDATE sources SET config = '{"tags":["ai","ml","vibecoding"]}' WHERE id = 'lobsters';`
- Note: the runtime seed rewrites `config` from the catalog on the next
  ingest, so revert `REGISTRY_0032` in `worker/sources/catalog.ts` in the same
  change, or the new values come back.
- To stop the sources instead: `UPDATE sources SET enabled = 0 WHERE id IN ('hn','lobsters');`

## 0033_llm_call_route.sql

- Change: adds two nullable columns to `llm_calls`, `route` (JSON array:
  requested id, then the model(s) it resolved to) and `provider`.
- Risk: none for existing rows (they stay NULL). The logger also adds both
  columns at runtime, so a DB without this migration still gets them.
- Rollback: redeploy the previous Worker; it never reads the columns. Only
  drop them if needed:
  `ALTER TABLE llm_calls DROP COLUMN route; ALTER TABLE llm_calls DROP COLUMN provider;`

## 0034_llm_call_id.sql

- Change: adds the nullable `llm_calls.call_id` column, shared by every
  attempt of one LLM invocation (a fallback chain logs one id).
- Risk: none for existing rows (they stay NULL). The logger also adds the
  column at runtime, and falls back to the 0033 insert when it is missing.
- Rollback: redeploy the previous Worker; it never reads the column. Only
  drop it if needed: `ALTER TABLE llm_calls DROP COLUMN call_id;`

## 0035_llm_call_cost_request.sql

- Change: adds two nullable `llm_calls` columns, `cost_usd` (AnyRouter
  `usage.cost`, USD) and `request_id` (AnyRouter `X-Request-ID`).
- Risk: none for existing rows (they stay NULL). The logger also adds both
  columns at runtime, and falls back to the 0034 insert when they are missing.
- Rollback: redeploy the previous Worker; it never reads the columns. Only
  drop them if needed:
  `ALTER TABLE llm_calls DROP COLUMN cost_usd; ALTER TABLE llm_calls DROP COLUMN request_id;`

## 0040_email_contributions.sql

- Change: adds `clerk_users.email_verified` (INTEGER, default 0; written by
  the Clerk webhook and clerk-sync) and creates `contributor_emails` (extra
  sender addresses, pending or confirmed), `contributor_email_sends` (confirmation-mail log for the daily
  cap) and `inbound_emails` (written by the `aidr-email` Worker, consumed by
  the `inbound-email` step), each with its indexes. Nothing existing
  is touched.
- Risk: none for the pipeline. Only the email Worker, the `inbound-email`
  step and the /contribute address list use the new tables. The Clerk
  webhook and clerk-sync upsert now write `email_verified`, so apply this
  migration before deploying that Worker or Clerk upserts fail (Svix retries
  them). Existing rows start unverified: run `POST /api/admin/clerk-sync`
  after applying.
- Rollback: delete the Email Routing rule for `submit@aidr.today` (stops
  intake at once) and redeploy the previous `aidr` Worker. Only drop the
  tables if needed (export first; comments hold user text):
  `DROP TABLE inbound_emails; DROP TABLE contributor_email_sends; DROP TABLE contributor_emails;`
  The column must stay while the new Worker runs; after rolling the Worker
  back it can go: `ALTER TABLE clerk_users DROP COLUMN email_verified;`

## 0041_clerk_verified_emails.sql

- Change: creates `clerk_verified_emails` (user_id, email). Each Clerk
  webhook and clerk-sync upsert deletes that user's rows and inserts the
  addresses Clerk currently marks verified.
- Risk: none for the pipeline. Apply before deploying the Worker that writes
  the table, or those upserts fail and Svix retries them. Run
  `POST /api/admin/clerk-sync` after applying so existing accounts are filled.
- Rollback: redeploy the previous Worker, then
  `DROP TABLE clerk_verified_emails;`

## 0046_day_videos.sql

- Change: creates `day_videos` (date PK, `youtube_id`, `short_id`, title,
  added_by, timestamps) for the optional video on `/date/YYYY-MM-DD`. No rows
  are seeded.
- Risk: none. The day page and the day sitemap read it in the same batch
  as the stories, without a fallback (#886); the deploy gate keeps it present.
- Rollback: redeploy the previous Worker, then `DROP TABLE day_videos;`

## 0047_item_content_log.sql

- Change: creates `item_content_log` (item, language, field, before, after,
  reason, time) and an index on `(item_id, created_at)`. No rows are seeded.
  Story reads treat a missing table as "no history". Apply this before the
  Worker that inserts a log row, or those writes fail.
- Risk: none for ranking, mail, or Telegram. A failed insert aborts the
  translation write it shares a batch with.
- Rollback: redeploy the previous Worker, then `DROP TABLE item_content_log;`

## 0045_translation_knowledge_seed_terms.sql

- Change: seeds nine active `translation_knowledge` rules (keep-English
  calques and preferred institution names) with `INSERT OR IGNORE`.
- Risk: the rules feed the VI glossary and the draft/review checks, so a bad
  rule triggers repairs; it never blocks a translation.
- Rollback: `DELETE FROM translation_knowledge WHERE id LIKE 'seed-%' AND id != 'seed-agent-keep-english';`
  (or set `status = 'disabled'` on one rule from the admin knowledge view).

## 0044_ai_sources_and_aggregator_caps.sql

Upserts `sources` rows. Roll back by deleting the new ids (`mistral`,
`nvidia-blog`, `nvidia-dev`, `microsoft-research`, `apple-ml`, `together-ai`,
`github-ai`, `latent-space`, `interconnects`, `import-ai`, `bens-bites`,
`ahead-of-ai`) or disabling them, and by restoring the `marketbrief` config to
`{"homepage":"https://marketbrief.now","topics":["ai"]}` and `huggingnews` to
`{}`. Items already fetched stay.

## 0043_hn_model_scope.sql

- Change: widens the Hacker News `sources.config` query so model releases,
  new model kinds, and new AI labs are in the newest-100 search.
- Risk: none for other rows. The next ingest seed writes the same config.
- Rollback: redeploy the previous Worker, then restore the 0032 query:
  `UPDATE sources SET config = '{"query":"AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic OR DeepSeek","popularMinPoints":40}' WHERE id = 'hn';`

## 0042_items_fetched_at_idx.sql

- Change: index `items(fetched_at)` so a run's stored-item list does not scan
  the table.
- Risk: none for existing rows. Apply before relying on that list under load.
- Rollback: `DROP INDEX idx_items_fetched_at;`

## 0048_items_read_indexes.sql

- Change: three indexes on `items`. No rows are rewritten.
  - `idx_items_status_published_at (status, published_at DESC)` serves
    `status = 'published'` plus a `published_at` range, `ORDER BY published_at`,
    and the day-archive `MIN`/`MAX(published_at)`.
  - `idx_items_status_fetched_at (status, fetched_at DESC)` serves
    `SELECT MAX(fetched_at) FROM items WHERE status = 'published'`.
  - `idx_items_merged_members (duplicate_of, source_id, points, comments, url) WHERE status = 'merged'`
    serves the re-rank join `FROM items WHERE status = 'merged' GROUP BY duplicate_of`.
    It is partial, so published re-rank updates do not maintain it.
- Apply: `pnpm --filter @aidr/web d1:migrate` on the target database. The
  statements are `CREATE INDEX IF NOT EXISTS`, so running the file again is
  safe. Apply before expecting the cheaper plans; reads stay correct without
  the indexes.
- Risk: none for stored rows. Building the indexes reads `items` once.
- Rollback: `DROP INDEX IF EXISTS idx_items_status_published_at; DROP INDEX IF EXISTS idx_items_status_fetched_at; DROP INDEX IF EXISTS idx_items_merged_members;`

## 0049_item_votes.sql

- Change: creates `item_votes` (item_id, user_id, value, updated_at). One
  row per signed-in reader per story. `value` is +1 or -1. Clearing a vote
  deletes the row, so `SUM(value)` is the net that `rank_score` folds into
  reader engagement. No rows are seeded.
- Risk: none for mail or Telegram. Apply this before deploying the
  Worker; the deploy gate refuses a Worker while it is missing. Feed,
  story, day and weekly reads join `item_votes` without probing it (#886).
- Rollback: redeploy the previous Worker, then `DROP TABLE item_votes;`
  Rank scores already written keep the vote term until the next re-rank.

## 0050_subscriber_token_and_source_indexes.sql

- Change: two indexes, no rows rewritten.
  - `idx_subscribers_unsubscribe_token (unsubscribe_token)` on `subscribers`
    is UNIQUE and serves the confirm/unsubscribe/prefs token lookups.
  - `idx_items_source_published (source_id, published_at)` on `items`
    serves the public sources rollup join.
- Apply: `pnpm --filter @aidr/web d1:migrate` on the target database.
  `CREATE INDEX IF NOT EXISTS` is safe to re-run.
- Risk: the UNIQUE index fails at apply time if a duplicate
  `unsubscribe_token` already exists; check
  `SELECT unsubscribe_token, COUNT(*) FROM subscribers GROUP BY 1 HAVING COUNT(*) > 1`
  first. Reads stay correct without either index.
- Rollback: `DROP INDEX IF EXISTS idx_subscribers_unsubscribe_token; DROP INDEX IF EXISTS idx_items_source_published;`

## 0051_social_trending_sources.sql

- Change: upserts `reddit-ml`, `reddit-localllama`, `reddit-singularity`,
  `techmeme` (name/type/config, never `enabled`), then
  `UPDATE sources SET enabled = 0 WHERE id = 'vnexpress-tech'`.
- Risk: none for existing rows. The upserts only create rows; the UPDATE
  flips one flag. If `vnexpress-tech` was already disabled the UPDATE is a
  no-op; if an operator re-enabled it on purpose, this re-disables it — the
  intended semantics of this change.
- Rollback: `DELETE FROM sources WHERE id IN ('reddit-ml', 'reddit-localllama', 'reddit-singularity', 'techmeme'); UPDATE sources SET enabled = 1 WHERE id = 'vnexpress-tech';`
  Items already ingested from the new rows keep their `source_id` and stay
  readable; they just stop refreshing.

## 0076_story_freshness.sql

- Change: new table `story_freshness` (`item_id` primary key) plus an index
  on `checked_at`. The shadow `freshness` step upserts one verdict row per
  checked top story. Nothing else reads it.
- Order: the migration must land before the new Worker. Without the table
  the step records `schema missing; apply migration 0076` and the run goes
  on. An older Worker never touches the table.
- Rollback: roll the Worker back (or set `FRESHNESS_CHECK` to anything but
  `shadow`) first, then `DROP TABLE IF EXISTS story_freshness;`. The rows
  are shadow data only, so nothing is lost.

## 0075_translation_rechecks.sql

- Change: new table `translation_rechecks` (`item_id` primary key,
  `attempted_at`). Backfill writes a row when it re-translates a stored VI
  row the draft check flagged, and never re-checks that item again.
- Order: the migration must land before the new Worker. Without the table
  the recheck load fails and backfill skips the recheck for that run. An
  older Worker never touches the table.
- Rollback: roll the Worker back first, then
  `DROP TABLE IF EXISTS translation_rechecks;`. The VI text a recheck
  replaced is in `item_content_log` (`reason = 'backfill'`, `before_text`).

## 0074_submission_review_attempts.sql

- Change: adds `submissions.review_attempts INTEGER NOT NULL DEFAULT 0`, the
  count of failed review runs. A row at the cap (5) is no longer selected by
  the review step.
- Order: the migration must land before the new Worker. Without the column
  the review select and the failure update both error. An older Worker
  ignores the column.
- Rollback: roll the Worker back first, then
  `ALTER TABLE submissions DROP COLUMN review_attempts;`. Rows that had hit
  the cap are picked up by review again.

## 0073_post_stats.sql

- Change: new table `post_stats` (channel, platform post id, UTC day,
  impressions, clicks), written once a day by the Facebook insights sync.
  Nothing is seeded or backfilled.
- Risk: none for sends or reads. The sync is best effort and runs behind a
  daily gate; an older Worker never touches the table.
- Rollback: roll the Worker back first, then `DROP TABLE IF EXISTS post_stats;`.
  Only the per-post reach history is lost.

## 0072_clerk_sync_attempts.sql

- Change: new table `clerk_sync_attempts` (`user_id` primary key, `last_at`
  epoch seconds), the per-user throttle for `syncClerkUserById`. Nothing is
  seeded.
- Order: the migration must land before the new Worker. Without the table
  every on-demand sync returns `error` and the contribute form shows
  `synced:false`. The webhook and backfill paths do not read it.
- Rollback: roll the Worker back first, then
  `DROP TABLE IF EXISTS clerk_sync_attempts;`. The rows are throttle state
  only, so nothing needs exporting.

## 0071_subscriber_mail_font.sql

- Change: adds `subscribers.mail_font TEXT NOT NULL DEFAULT 'sans'`, the
  headline font a subscriber picks for the digest email (`sans` or `serif`).
  `ensureMailSchema` runs the same ALTER at runtime and ignores a duplicate
  column.
- Order: the new Worker reads and writes the column, so the migration must
  land with or before it. An older Worker ignores the column.
- Rollback: roll the Worker back first, then
  `ALTER TABLE subscribers DROP COLUMN mail_font;`. Rolling back only the
  Worker needs no SQL: the column keeps its default and nothing reads it.
  Subscribers who chose `serif` fall back to sans.

## 0070_notify_posts.sql

- Change: new table `notify_posts` (channel, story id, message id, post
  kind, caption hash and the caption as sent), written when a story post is
  `sent`, and new column `notifications.story_id`, set on the digest
  highlight row. Nothing is seeded or backfilled. Existing rows keep NULL.
- Risk: none for sends. Both writes are best effort: before the file is
  applied they log an error and the post still counts as sent. The admin
  caption edit then finds no recorded post and refuses to edit.
- Rollback: roll the Worker back first, then
  `DROP TABLE IF EXISTS notify_posts;`. Export it first if the captions are
  needed for an audit. `story_id` can stay: older code never reads it. To
  drop it, `ALTER TABLE notifications DROP COLUMN story_id;`.

## 0069_hn_popular_without_query.sql

- Change: sets the `hn` row's config to `{"popularMinPoints":20}`,
  name/type/config only, never `enabled`. The `query` key goes: HN Algolia
  required every word of it, `OR` included, so it matched nothing (#873).
- Order: a push to master runs Migrate D1 first, then Deploy Web Worker
  (`needs: migrate`), so this file lands before the new Worker uploads and
  the deploy's `check:migrations` gate passes. The Worker
  live in that minute must be the #874 Worker or later. Its adapter ignores
  `query` and reads this config as the front page plus every story at 20+
  points, which is the intended behavior. A fresh isolate of that Worker
  can seed the 0043 config back during the minute, which the same adapter
  reads as a floor of 40, and the new Worker's first ingest writes this
  config again.
- Merge only after #874's deploy has finished. An adapter older than #874
  runs an unqueried newest-100 search with this config: 42 items in one run
  on 2026-10-16, 20 of them under 5 points. `deploy-web` cancels an
  in-progress deploy when a newer push arrives, so merging both PRs close
  together can leave the older Worker live when this file applies.
- Risk: none for other rows. HN gains popular AI stories that never reached
  the front page, at most 14 in 48h as measured on 2026-10-16.
- Rollback: redeploy the #874 Worker. Its seed writes the 0043 config back
  before its first fetch, and its adapter reads that as a floor of 40. To
  restore the row by hand:
  `UPDATE sources SET config = '{"query":"AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic OR DeepSeek OR \"language model\" OR \"foundation model\" OR \"open weights\" OR \"AI lab\" OR \"world model\" OR \"video model\"","popularMinPoints":40}' WHERE id = 'hn';`

## 0068_ext_events.sql

- Change: new table `ext_events`. One row per UTC day, extension event and
  key (channel for `channel_click`, language for `lang_change`, `''`
  otherwise), holding a count and nothing that identifies an install.
  Written by `GET /api/extension`; read by `GET /api/system/extension`
  (28 days).
- Risk: none for existing rows. Apply it before the Worker deploys so events
  count from the first request. Without it the route answers as before and
  writes nothing. `GET /api/system/extension` reads it without a fallback
  (#886); the deploy gate keeps it present.
- Rollback: deploy the previous Worker; `DROP TABLE ext_events;`. Nothing
  else holds a value derived from it.

## 0067_mail_daily_stats.sql

- Change: new table `mail_daily_stats`, one row per UTC day and digest
  language with `sent`, `failed` and `unsubscribed` counts and nothing that
  identifies a subscriber. Written by the daily and weekly send lanes and
  by unsubscribe (`worker/mail/stats.ts`); read by
  `GET /api/system/mail-stats` (28 days).
- Risk: none for existing rows. Apply it before or after the Worker
  deploys: until it exists every write is skipped silently, and sending and
  unsubscribing are unaffected. `GET /api/system/mail-stats` reads it
  without a fallback (#886). Days sent before it is applied are never
  counted.
- Rollback: deploy the previous Worker; `DROP TABLE mail_daily_stats;`.
  Nothing else holds a value derived from it.

## 0066_item_summary_checked.sql

- Change: adds nullable `items.summary_checked_at` (unix seconds). Nothing
  is seeded. backfill-content's summary leg selects only NULL rows and sets
  it on each fetch, so each row is fetched once (#811).
- Risk: none for existing rows. The Worker probes the column, so either
  order works. Until it is applied the summary leg uses the old query, logs
  a warning, and refetches its 15-row head every run as before.
- Rollback: roll the Worker back first, then
  `ALTER TABLE items DROP COLUMN summary_checked_at;`. After a re-apply
  every row matching the summary query is fetched once more.

## 0065_item_reads.sql

- Change: new table `item_reads` with index `idx_item_reads_day`. One row
  per story, UTC day, arrival channel and kind (`open` or `outbound`),
  holding a count and nothing that identifies a reader. Written by
  `POST /api/read`; read by the homepage feed order (`getFeed`, today and
  yesterday) and `GET /api/system/reads` (28 days). Stored `rank_score`
  never reads it.
- Risk: none for existing rows. Apply it before the Worker deploys; the
  deploy gate refuses a Worker while it is missing. The homepage `getFeed`
  joins the table without probing it (#886).
- Rollback: deploy the previous Worker; `DROP TABLE item_reads;`. Nothing
  else holds a value derived from it. Never drop it under a Worker that
  still reads it: the homepage feed query fails.

## 0064_hf_trending_source.sql

- Change: upserts one probation row, `hf-trending` (type `hftrending`,
  `{"maxItems":2}`), name/type/config only, never `enabled`.
- Risk: none for existing rows. The runtime seed inserts the same row on the
  first ingest after deploy, so applying this file before or after the
  deploy is equivalent. The row adds at most 2 items per run.
- Rollback: deploy the previous Worker first (its seed does not re-create
  the row and it has no `hftrending` adapter, so it skips the row), then
  `DELETE FROM sources WHERE id = 'hf-trending';`. Items already ingested
  keep their `source_id` and stay readable.

## 0063_unmerge_checks.sql

- Change: new table `unmerge_checks`, one model same-story verdict per
  `unmerge --dangling` restore candidate (#797). Written only by
  `POST /api/admin/unmerge/check`; read by the dangling unmerge planner.
- Risk: none for existing rows. The Worker and the local
  `agent unmerge --dangling` dry run read the table, so apply it before
  deploying; until then the dangling dry run fails with
  "wrangler d1 execute failed".
- Rollback: deploy the previous Worker; `DROP TABLE unmerge_checks;`. The
  verdicts came from model calls, so export the rows first if they may be
  needed again.

## 0062_day_video_posts.sql

- Change: new table `day_video_posts` (one row per date and Telegram
  channel the day's video was posted to), written by
  `PUT /api/admin/day-videos/:date/posts` and the Worker's card post, read
  by the day video watchdog.
- Risk: none for existing rows. Apply it and deploy the Worker before a
  `publish.mjs` with `day-video-posted` posts to Telegram: until then the
  record call fails after the post, and the next `--prod` run records it.
- Rollback: deploy the previous Worker; `DROP TABLE day_video_posts;`. The
  previous watchdog reads Telegram from the daily-reel jobs API instead.

## 0061_tldr_snapshot_fallback.sql

- Change: adds nullable `tldr_snapshots.fallback`. `ensureDailyTldr` writes
  1 for a headline-only digest and 0 for a model digest, and the homepage
  writes 1 when it rebuilds the digest from titles; nothing is backfilled.
- Risk: the Worker selects and writes the column, so apply it before
  deploying. Existing rows stay NULL and are replaced by the next refresh
  as before.
- Rollback: roll the Worker back first, then
  `ALTER TABLE tldr_snapshots DROP COLUMN fallback;`. A failed refresh then
  overwrites the model digest with headlines again.

## 0060_weekly_digests.sql

- Change: new table `weekly_digests` (one rolling 7-day digest per
  `end_date` for weekly email subscribers). `ensureMailSchema` also adds
  `subscribers.weekly_day INTEGER NOT NULL DEFAULT 1` at runtime.
- Risk: none for existing rows. Weekly subscribers default to Monday, which
  reads the existing `weekly_snapshots` edition.
- Rollback: deploy the previous Worker; `DROP TABLE weekly_digests;` and
  optionally `ALTER TABLE subscribers DROP COLUMN weekly_day;`. Weekly
  subscribers then get the Monday edition only.

## 0059_subscriber_frequency.sql

- Change: none in SQL (`SELECT 1`). `ensureMailSchema` adds
  `subscribers.frequency TEXT NOT NULL DEFAULT 'daily'` and
  `subscribers.last_weekly_sent TEXT` at runtime, like `digest_size` (0019).
- Risk: none for existing rows: every subscriber defaults to `daily` and keeps
  getting the daily digest. Weekly subscribers get the weekly edition and no
  daily digest.
- Rollback: deploy the previous Worker. The columns can stay (unread);
  to drop them, `ALTER TABLE subscribers DROP COLUMN last_weekly_sent;
  ALTER TABLE subscribers DROP COLUMN frequency;`. Weekly subscribers then
  get the daily digest again.

## 0058_source_refresh.sql

- Change: upserts the re-declared rows (`reddit-ml`, `reddit-localllama`,
  `reddit-singularity`, `xai`, `ahead-of-ai`, `arstechnica-ai`) and 13 new
  probation rows (name/type/config, never `enabled`), then
  `UPDATE sources SET enabled = 0` for the first five. `arstechnica-ai`
  gets the technology-lab feed URL and the AI title filter.
- Risk: none for existing items. The disables are the intended semantics even
  if an operator had re-enabled one. The new rows add at most 1 to 2 items
  per source per run, and each is a normal row an operator can switch off.
- Rollback: `DELETE FROM sources WHERE id IN ('release-ollama', 'release-vllm', 'release-transformers', 'release-codex', 'hf-papers', 'openrouter-models', 'hf-models-qwen', 'hf-models-deepseek', 'hf-models-moonshotai', 'hf-models-zai-org', 'hf-models-mistralai', 'ai2', 'genk-ai'); UPDATE sources SET enabled = 1 WHERE id IN ('reddit-ml', 'reddit-localllama', 'reddit-singularity', 'xai', 'ahead-of-ai');`
  and set `arstechnica-ai` back to `https://arstechnica.com/ai/feed/` without
  `keywordFilter`. Items already ingested keep their `source_id` and stay
  readable; they just stop refreshing. Roll the Worker back first: an old
  Worker has no adapter for the four new types and skips those rows.

## 0052_day_videos_vi.sql

- Change: rebuilds `day_videos` (create new, copy, drop, rename) to add
  `youtube_id_vi`, `short_id_vi`, `title_vi` and a CHECK that needs one of
  the four ids. Existing rows keep their English ids; the `_vi` columns start
  NULL.
- Risk: the table is dropped inside the migration, so it must run as one
  unit. Deploy this migration before the Worker that reads the `_vi` columns.
- Rollback: Vietnamese rows are lost on a rebuild back to the old shape, so
  save them first: `SELECT * FROM day_videos WHERE youtube_id_vi IS NOT NULL
  OR short_id_vi IS NOT NULL;`. Then recreate `day_videos` with the 0046
  columns and copy `date, youtube_id, short_id, title, added_by, created_at,
  updated_at` for rows where `youtube_id IS NOT NULL OR short_id IS NOT NULL`.

## 0053_notify_summaries.sql

- Change: adds the `notify_summaries` cache (one short Telegram caption
  summary per item and language). Nothing is seeded; no existing table is
  touched.
- Risk: none for readers. Deploy it before the Worker that reads it; if the
  table is missing the Worker logs a warning and trims the caption at a
  sentence or word boundary instead.
- Rollback: `DROP TABLE notify_summaries;`. The summaries are regenerated on
  the next send.

## 0054_email_feedback.sql

- Change: new table `email_feedback` (one vote per subscriber token and
  edition date) and one index. Written by `GET /feedback` from the digest
  mail's Yes / Not really links; read by `GET /api/admin/mail/feedback` and
  `aidr-agent audit`. No existing table is touched.
- Risk: none for the pipeline. Apply it before deploying the Worker that
  sends the links; until then `/feedback` still shows the thank-you page but
  logs the failed write and stores nothing.
- Rollback: roll the Worker back first (old mail has no feedback links), then
  `DROP INDEX IF EXISTS idx_email_feedback_date_lang; DROP TABLE IF EXISTS email_feedback;`.
  Export first if the votes matter:
  `SELECT date, lang, vote, COUNT(*) FROM email_feedback GROUP BY 1, 2, 3;`

## 0055_items_summary_en.sql

- Change: adds `items.summary_en` (LLM English summary) and
  `items.summary_en_revision`. Nothing is seeded; `items.summary` is not
  touched.
- Risk: reader queries (feed, story, mail, notify) select these columns, so
  apply it before deploying the Worker. Until the backfill-en-summary step
  fills a row, readers see the raw summary as before.
- Rollback: roll the Worker back first, then
  `ALTER TABLE items DROP COLUMN summary_en_revision; ALTER TABLE items DROP COLUMN summary_en;`.
  The summaries are regenerated after a re-apply.

## 0057_notify_digest_items.sql

- Change: new table `notify_digest_items` (channel, local date, item id: the
  stories each channel's digest carried). Written when a digest sends; read
  by trending to skip a story the digest already showed. Nothing is seeded;
  no existing table is touched.
- Risk: none for the daily pipeline. Before it is applied the digest-item
  write and read log an error and trending falls back to its own recent
  posts only, so a trending post may repeat a digest story. Apply it before
  deploying the Worker.
- Rollback: roll the Worker back first, then
  `DROP TABLE IF EXISTS notify_digest_items;`. The rows are a 48-hour dedup
  memory, so nothing needs exporting.

## 0056_weekly_snapshots.sql

- Change: new table `weekly_snapshots` (one row per ISO week: ranked item
  ids, EN/VI intro and one-liners, `fallback`). Written by the ingest
  `weekly` step; read by `/week/*`, `/weeks`, `/week/*.md` and
  `/api/week/*`. No existing table is touched.
- Risk: none for the daily pipeline. Before it is applied the `weekly` step
  records `failed` (no such table) and every weekly surface 404s; the day
  page shows no week link.
- Rollback: roll the Worker back first, then
  `DROP TABLE IF EXISTS weekly_snapshots;`. Editions are rebuilt only for the
  last closed week after a re-apply; export older weeks first if they matter:
  `SELECT week, issue, intro_en, intro_vi FROM weekly_snapshots;`

## 0039_suggestion_applied_changes.sql

- Change: adds the nullable `translation_suggestions.applied_changes`
  column (JSON list of per-field edits). New code also writes
  `field = 'auto'` for free-form suggestions.
- Risk: none for existing rows (they stay NULL). Apply before deploying the
  Worker that writes it.
- Rollback: the previous Worker reviews `field` as title/summary only, so
  park free-form rows first, or they are reviewed as summary edits:
  `UPDATE translation_suggestions SET status = 'needs_review' WHERE field = 'auto' AND status IN ('pending', 'reviewing');`
  Then redeploy the previous Worker. Only drop the column if needed:
  `ALTER TABLE translation_suggestions DROP COLUMN applied_changes;`

## 0038_translation_knowledge.sql

- Change: creates `translation_knowledge` (reusable EN→VI terminology rules
  learned from accepted suggestions) with a unique `(kind, source_term)`
  index and a status index, and seeds one active rule,
  `seed-agent-keep-english` ("agent" stays English; "đại lý" / "đặc vụ"
  fail QA).
- Risk: active rules add a glossary to VI translate, TL;DR and repair
  prompts and fail translation QA on a forbidden phrase, which sends the
  translation to repair. A bad rule can cause extra repairs.
- Rollback: disable rules first, which stops both effects without a deploy:
  `UPDATE translation_knowledge SET status = 'disabled';`. The previous
  Worker never reads the table. Only drop it if needed (export it first; it
  holds learned rules):
  `DROP TABLE translation_knowledge;`

## 0037_suggestion_instant_review.sql

- Change: adds four nullable `translation_suggestions` columns
  (`applied_text`, `reviewed_at`, `review_started_at`, `review_run_id`) and
  two `(user_id, created_at)` indexes, one on `translation_suggestions` and
  one on `submissions`. New code also writes two new status values,
  `reviewing` (claimed by a reviewer) and `needs_review` (waiting for an
  admin).
- Risk: none for existing rows (they stay NULL). The new Worker's reviewer
  writes these columns, so apply the migration before deploying it.
- Rollback: redeploy the previous Worker. It only reads `pending` rows, so
  move the new statuses back first or they stay invisible to it:
  `UPDATE translation_suggestions SET status = 'pending' WHERE status IN ('reviewing', 'needs_review');`
  Only drop the schema if needed:
  `DROP INDEX idx_suggestions_user_created; DROP INDEX idx_submissions_user_created;`
  then `ALTER TABLE translation_suggestions DROP COLUMN applied_text;` and the
  same for `reviewed_at`, `review_started_at`, `review_run_id`.

## 0036_cloudflare_blog_source.sql

- Change: upserts one `sources` row, `cloudflare-blog` (rss, AI keyword
  filter, maxItems 5). Never touches `enabled`.
- Risk: up to 5 more items per run reach scoring; the score budget test
  keeps the worst case inside the 4-minute step.
- Rollback (preferred): `UPDATE sources SET enabled = 0 WHERE id = 'cloudflare-blog';`
  Deleting the row is also safe once its items are not needed:
  `DELETE FROM sources WHERE id = 'cloudflare-blog';` (revert
  `CLOUDFLARE_BLOG_SOURCE` in `worker/sources/catalog.ts` in the same change,
  or the runtime seed re-creates it).

## 0001 to 0026

Read from the SQL files. Most only create tables, indexes and columns, or
insert missing rows. For those, rollback is redeploying the previous Worker:
old code ignores the extras, and the columns and tables stay in place. Do not
drop them to roll back. Exceptions are listed at the end of this section.

### Additive: redeploy the previous Worker

- 0001_init.sql: base tables (`sources`, `items`, `translations`, `tldr_snapshots`, `workflow_runs`), indexes and two seed source rows (`INSERT OR IGNORE`). This is the base schema; nothing older exists to roll back to.
- 0002_item_sources.sql: table `item_sources`.
- 0003_llm_tokens.sql: column `items.llm_tokens`.
- 0004_subscribers.sql: table `subscribers` and column `tldr_snapshots.sent_at`. Dropping `subscribers` loses every subscriber; restore from Time Travel instead.
- 0005_duplicate_of.sql: column `items.duplicate_of`. It holds merge results; do not clear it.
- 0006_item_content.sql: column `items.image_url`.
- 0007_translation_suggestions.sql: table `translation_suggestions` and three indexes. Holds reader input.
- 0008_submissions.sql: table `submissions`, three indexes and the `user` source row (`INSERT OR IGNORE`). Holds reader input. Stop the source with `UPDATE sources SET enabled = 0 WHERE id = 'user';` rather than deleting it.
- 0009_subscriber_timezone.sql: columns `subscribers.timezone` and `subscribers.last_sent_date`. Removing `last_sent_date` can make a digest send twice.
- 0010_topics.sql: table `topics` and one index.
- 0011_translation_qa.sql: columns `translations.qa_rating` and `translations.qa_at`.
- 0012_workflow_run_stats.sql: column `workflow_runs.stats`.
- 0013_llm_calls.sql: table `llm_calls` and one index.
- 0014_notifications.sql: table `notifications`. It is the guard against posting a story twice; never drop or clear it while Telegram or email is on.
- 0015_admin_audit.sql: table `admin_audit` and one index.
- 0015_mail.sql: tables `email_templates`, `email_campaigns`, `email_sends`, `subscriber_sources`, `subscribe_attempts` and one index. Dropping them loses campaign history and subscriber attribution.
- 0016_llm_calls_usage.sql: columns `llm_calls.prompt_tokens`, `completion_tokens`, `cached_tokens`.
- 0024_item_media_manifest.sql: column `items.media_manifest`, default `'[]'`. Old code ignores it and keeps using `image_url`.
- 0025_llm_call_run_identity.sql: columns `llm_calls.run_id`, `error_code`, `error_status` and one index.
- 0026_clerk_users.sql: table `clerk_users` and two indexes. It only holds a local copy of Clerk user rows.

### Source rows: additive, disable to stop

These only `INSERT OR IGNORE` source rows, like 0027. To stop a source, run
`UPDATE sources SET enabled = 0 WHERE id IN (...)`. Delete a row only if no
item references it, and remove it from `worker/sources/catalog.ts` too.

- 0018_vendor_blogs.sql: `openai`, `anthropic`, `google-ai`, `hf-blog`.
- 0020_marketbrief.sql: `marketbrief`.
- 0021_xai_deepmind_aws.sql: `xai`, `deepmind`, `aws-ml`, `google-dev`.
- 0022_editorial_rss.sql: `mit-tr-ai`, `marktechpost`, `google-research`, `simonwillison`, `the-decoder`, `mit-news-ai`, `lastweekin-ai`.

### No-op

- 0019_subscriber_prefs.sql: `SELECT 1;` only. The `digest_size` column is added at runtime by `ensureMailSchema` (`worker/mail/schema.ts`), so there is nothing here to roll back. To remove the column, revert that code too.

### Rewrites data: specific recovery

- 0017_topic_learning.sql: adds tables `topic_daily` and `learned_keywords` with indexes and inserts the `lobsters` source, but it also runs `UPDATE sources SET config = ... WHERE id = 'hn'`, which replaces the HN query from 0001 with a longer one. The old value: `UPDATE sources SET config = '{"query":"AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic"}' WHERE id = 'hn';`. Migration 0032 has since replaced this config again, and the runtime seed rewrites `config` from the catalog, so change `worker/sources/catalog.ts` as well. The two new tables hold learned data; export `learned_keywords` before dropping it.
- 0023_translation_reviews.sql: adds columns to `items` and `translations` (`source_lang`, `source_revision`, `target_lang`, `qa_*`), the tables `translation_reviews`, `translation_review_attempts`, `translation_review_state` and `translation_review_resolutions` with indexes, and triggers. Three things need care:
  - Backfill: an `UPDATE translations` sets `source_lang` and `target_lang` for `en` and `vi` rows. Those columns were new, so the values replaced were only the defaults (`en`, `vi`); no earlier data is lost and nothing needs undoing.
  - Immutable history: `translation_reviews`, `translation_review_attempts` and `translation_review_resolutions` have triggers that abort every `UPDATE` and `DELETE`. To clear or drop one, run `DROP TRIGGER` on its two `trg_..._immutable_*` triggers first, and export the rows before, because they are the audit trail.
  - Live triggers: `trg_items_source_revision`, `trg_translations_candidate_invalidation` and `trg_translations_marker_invalidation` keep firing on item and translation edits even after a Worker rollback. They bump `items.source_revision`, clear the `qa_*` markers and reset `translation_review_state` to `pending`. Old code tolerates that. Do not drop the columns they touch without dropping the triggers first, or every item edit errors.
  - Retry caps live in `translation_review_state.attempt_count`; do not reset it (see `translation-qa.integration.test.ts`).

## When to restore instead

Use D1 Time Travel only if data, not schema, is damaged (for example a bad
manual `DELETE` or `UPDATE`):

1. `pnpm exec wrangler d1 time-travel info aidr` to see the retention window.
2. Restore to a timestamp before the change:
   `pnpm exec wrangler d1 time-travel restore aidr --timestamp=<RFC3339>`.
   The restore rewinds the whole database, including subscribers and
   notification rows written since. Check `notifications` afterwards so a
   digest or trending post is not sent twice.
3. Run `pnpm --filter @aidr/web check:migrations` and `GET /api/health`.
4. If the restore went past a migration, the ledger rewinds with it. Deploy
   applies the missing migrations again. This is safe for the additive ones
   (`IF NOT EXISTS`, `INSERT OR IGNORE`). Bare `ALTER TABLE ... ADD COLUMN`
   files (0003, 0004, 0005, 0006, 0009, 0011, 0012, 0016, 0023, 0024, 0025)
   fail with "duplicate column name" if the column survived; treat that as
   already applied and re-insert the ledger row. 0017 and 0032 overwrite
   source config again, so check `sources.config` afterwards.

## 0077_workflow_runs_started_order.sql

- Change: new expression index `idx_workflow_runs_started_order` on
  `workflow_runs`, matching `WORKFLOW_RUN_STARTED_AT_ORDER_SQL, id`. Reads only;
  no rows change.
- Order: any. Without it the same queries return the same rows by scanning.
- Rollback: `DROP INDEX IF EXISTS idx_workflow_runs_started_order;`. Nothing is
  lost.

## 0078_story_og_cards.sql

- Change: new table `story_og_cards` (rendered story card hash per story and
  language). Written only by `POST /api/admin/og-cards/ack`.
- Order: before the Worker that reads it. The story page read is best effort,
  so a Worker that runs first only falls back to the `/api/og` route.
- Rollback: `DROP TABLE IF EXISTS story_og_cards;`. Pages fall back to the
  Worker card route; the R2 objects stay and are re-acked on the next run.

## 0079_yt_state.sql

- Rollback: `DROP TABLE IF EXISTS yt_state;`. The table holds the YouTube
  refresh token the one-click sign-in stored, the cached access token and the
  sign-in nonces. Dropping it falls back to the `YOUTUBE_REFRESH_TOKEN` Worker
  secret; if Google rotated that token, sign in again from the emailed link.

## 0081_notifications_posted_idx.sql

- Rollback: `DROP INDEX IF EXISTS idx_notifications_channel_posted;`. The index
  only serves the feed's recent-sent-posts query; dropping it brings back the
  full scan and sort, with no data change.

## 0082_item_llm_tries.sql

- Rollback: `DROP TABLE IF EXISTS item_llm_tries;`. The old Worker never reads
  it. Without the table the new Worker's backfill queries fail, so roll the
  Worker back first.

## 0083_tldr_input_hash.sql

- Rollback: `ALTER TABLE tldr_snapshots DROP COLUMN input_hash;` and
  `ALTER TABLE tldr_snapshots DROP COLUMN input_attempts;`, after the Worker
  rollback. The old Worker ignores both columns, so leaving them is safe.

## 0084_clerk_webhook_ids.sql

- Rollback: `DROP TABLE IF EXISTS clerk_webhook_ids;` and
  `ALTER TABLE clerk_users DROP COLUMN source_updated_at;`, after the Worker
  rollback. Dropping them only removes the replay guard; the old Worker never
  reads them, so leaving them is safe.

## 0085_admin_audit_actor.sql

- Rollback: `ALTER TABLE admin_audit DROP COLUMN actor;`, after the Worker
  rollback. Dropping it loses who ran each admin action since the deploy. The
  old Worker ignores the column, so leaving it is safe.

## 0086_ios_store_stats.sql

- Rollback: `DROP TABLE IF EXISTS ios_store_stats;`, after the Worker rollback.
  Without the table the admin store-stats routes fail and the Clients panel
  shows no App Store Connect numbers; nothing else reads it. The rows are a
  copy of Apple's reports, and the next daily ios-analytics run refills the
  last 30 days, so nothing is lost.

## 0087_media_reports.sql

- Rollback: `DROP TABLE IF EXISTS media_reports;`, after the Worker rollback.
  Without the table `POST /api/report` answers 503 (the app shows "couldn't
  send"), and the admin media-reports route reports the error in a 200. The rows are reader reports of
  bad pictures and videos; dropping them loses only reports not yet read.

## 0088_push_devices.sql

- Rollback: set `PUSH_ENABLED` off and roll back the Worker, then
  `DROP TABLE IF EXISTS push_jobs; DROP TABLE IF EXISTS push_devices;`.
  Without the tables `PUT /api/push/devices` answers 500 and the `push` step
  fails when it is enabled; nothing else reads them. Dropping
  `push_devices` loses registrations until each app registers again (at
  least weekly), and dropping `push_jobs` makes the next run seed again.

## 0089_paper_of_day.sql

- Rollback: roll back the Worker, then `DROP TABLE IF EXISTS paper_of_day;`.
  Without the table the `paper` ingest step logs a failed read and skips (the
  run goes on), and `/papers`, `/papers/<date>` and `/api/papers` answer
  500. Nothing else reads it. Dropping it loses the picks and their
  explainers; the step picks again from the stored stories of the last two
  dates only.

## 0090_model_releases.sql

- Change: new table `model_releases` (one row per model a model-listing API
  announced) and one index. Written by the ingest `model-releases` step,
  read by `/models`, `/api/models` and `/models.xml`.
- Order: before the Worker that writes it. A Worker that runs first logs the
  `model-releases` step as failed each run and the three surfaces answer 500;
  items, ranking, email and Telegram are not affected.
- Rollback: roll the Worker back, then
  `DROP INDEX IF EXISTS idx_model_releases_released; DROP TABLE IF EXISTS model_releases;`.
  The rows are copies of Hugging Face and OpenRouter listings; models still
  inside the 26h fetch window come back on the next run, older ones are lost.

## 0091_push_device_topics.sql

- Change: one column, `push_devices.topics` (comma list of interest ids,
  default empty). Written by `PUT /api/push/devices`, read by the push
  consumer to filter trending alerts.
- Order: before the Worker that writes it. Without the column `PUT
  /api/push/devices` answers 500 and the consumer's device query fails;
  `PUSH_ENABLED` stays off, so nothing is sent either way.
- Rollback: roll the Worker back. Old Worker code ignores the column, so the
  schema can stay. To remove it anyway:
  `ALTER TABLE push_devices DROP COLUMN topics;`. That drops only each
  device's topic filter; the next registration sets it again.

## 0092_explain_related.sql

- Change: four new tables. `story_explain` (prepared Explain text per story and
  language), `story_related` with its index and `story_related_checked` (More on
  this), and `explain_reports` (answer reports from the app, no answer text).
  Written by the ingest `explain` step (and, later, the `related` step and
  `POST /api/report`); read by `GET /api/story/:id` only while
  `EXPLAIN_ENABLED = "1"`.
- Order: before the Worker that writes it. A Worker that runs first logs the
  `explain` step as failed each run (the run goes on); nothing else reads the
  tables.
- Rollback: set `EXPLAIN_ENABLED` off and roll the Worker back, then
  `DROP TABLE IF EXISTS explain_reports; DROP TABLE IF EXISTS story_related_checked; DROP INDEX IF EXISTS idx_story_related_item; DROP TABLE IF EXISTS story_related; DROP TABLE IF EXISTS story_explain;`.
  The prepared text is written again from the stored stories (at most 8 calls
  a run); the reports are lost.

## 0093_story_summaries.sql

- Change: one new table, `story_summaries` (the very short and medium versions
  of a story's summary, per story and language). Written by the ingest
  `summary-lengths` step; read by the API only while
  `SUMMARY_LENGTHS_ENABLED = "1"`, which ships off.
- Order: before the Worker that writes it. A Worker that runs first logs the
  `summary-lengths` step as failed each run (the run goes on); nothing else
  reads the table.
- Rollback: set `SUMMARY_LENGTHS_ENABLED` off and roll the Worker back, then
  `DROP TABLE IF EXISTS story_summaries;`. The versions are written again from
  the stored stories (at most 12 stories a run).

## 0094_reader_reports.sql

- Change: one new table, `reader_reports`, with three indexes. It copies every
  row of `media_reports` (image to `picture`, video to `video`) and
  `explain_reports` (to `explain`) once; both old tables stay unread and
  unwritten. Written by `POST /api/report` and read by `GET /api/admin/reports`
  and the `list_reader_reports` MCP tool. The run that prunes old rows nulls
  notes after 90 days and deletes reports after 365.
- Order: before the Worker that writes it. Without the table `POST /api/report`
  answers 503 (the app shows "couldn't send"), the admin reports route reports
  the error in a 200, and the prune logs and moves on.
- Rollback: roll the Worker back, then `DROP TABLE IF EXISTS reader_reports;`
  (its indexes go with it). The old Worker writes `media_reports` and
  `explain_reports` again; reports sent since the migration, summary,
  translation, link and feedback ones included, are lost.

## 0095_image_checked_version.sql

- Change: one new nullable column, `items.image_checked_version`. Written by
  the picture retry in `backfill-content` (`IMAGE_FINDER_VERSION`); NULL means
  the story was never retried.
- Order: before the Worker that writes it. A Worker that runs first logs
  `backfill-content image retry failed` (no such column) each run and goes on;
  nothing else reads the column.
- Rollback: roll the Worker back, then
  `ALTER TABLE items DROP COLUMN image_checked_version;`. The old Worker does
  not read it. A rollback loses which stories were retried, so a redeploy
  retries the recent imageless ones once more (at most 8 stories a run).

## 0096_news_marketing_sources.sql

- Change: upserts five probation `rss` rows, `niemanlab`, `pressgazette`,
  `digiday`, `martech` and `adexchanger` (#1332), name/type/config only,
  never `enabled`. Each has the AI title filter and `maxItems` 2.
- Risk: none for existing rows. The runtime seed inserts the same rows on the
  first ingest after deploy, so applying this file before or after the deploy
  is equivalent. The rows add at most 10 items a run to the scorer.
- Rollback: to stop the intake, set `enabled = 0` on the five ids. To remove
  it, deploy the previous Worker first (its seed does not re-create the rows),
  then `DELETE FROM sources WHERE id IN ('niemanlab', 'pressgazette',
  'digiday', 'martech', 'adexchanger');`. Items already ingested keep their
  `source_id` and stay readable.

## 0097_content_version.sql

- Change: creates `content_version`, one row (`id = 1`) with `version`,
  `changed_at` and `purged_version`, seeded at version 1 and unpurged
  (plans/cache-scale-2026-12.md). The Worker bumps it at each content change
  and reads it on edition routes.
- Risk: none for existing tables. Until a purge is recorded the edge keeps
  each route's own short lifetime, so applying this file before the deploy
  changes nothing a reader sees. A Worker without the table reads no state
  and behaves as before.
- Rollback: roll the Worker back, then `DROP TABLE content_version;`. The old
  Worker does not read it. Dropping it under the new Worker is also safe: it
  falls back to the short lifetimes and unversioned Worker-cache keys.

## 0098_papers.sql

- Change: creates `papers` (the paper catalog, one row per arXiv id) and
  the link tables `paper_stories` and `paper_models`, with partial indexes
  on `hf_listed_on`, `trending_at` and `arxiv_listed_on`. Nothing is
  seeded; the ingest `papers` step and `agent backfill-papers` fill them.
- Risk: none for existing tables. A Worker without the tables fails only the
  `papers` step (recorded on the run, the run goes on); the new Worker's
  model-release write also inserts into `paper_models`, so apply this file
  before that deploy, as the deploy gate does.
- Rollback: roll the Worker back, then `DROP TABLE paper_models; DROP TABLE
  paper_stories; DROP TABLE papers;`. The old Worker reads none of them. The
  catalog is rebuilt from its sources by rerunning the backfill.

## 0099_model_release_benchmarks.sql

- Change: adds the nullable `model_releases.benchmarks` column, a JSON array
  of the results a model's Hugging Face card states in `model-index`
  (ALGORITHM.md §8b). The `model-releases` ingest step writes it and
  `/api/models` returns it for the iPhone release screen.
- Risk: additive, and an old Worker ignores the column. The new Worker
  selects it, so `/models`, `/api/models` and `/models.xml` fail with a query
  error if it deploys before this file is applied; the deploy applies
  migrations first.
- Rollback: roll the Worker back, then
  `ALTER TABLE model_releases DROP COLUMN benchmarks;`. The results are
  re-read from Hugging Face on a later run, so nothing is lost for good.

## 0100_hf_org_avatars.sql

- Change: adds the `hf_org_avatars` table (org, avatar_url, checked_at), the
  Hugging Face avatar of each organization, resolved by the model-releases
  ingest step so `/api/models` can give a release a logo (feat/model-logos).
- Risk: additive; an old Worker ignores the table. The new Worker joins it,
  so the models queries fail if it deploys before this file is applied; the
  deploy applies migrations first.
- Rollback: roll the Worker back, then `DROP TABLE hf_org_avatars;`. The
  avatars are resolved again on later runs.

## 0101_model_release_history.sql

- Change: rebuilds `model_releases` with the same columns plus
  `source_url`, `open_weights`, `base_model`, `notable` and `flagship`,
  and a CHECK that also accepts `source_url` as a row's only link, for the
  history backfilled from Epoch AI (ALGORITHM.md §8b, "History and
  paging"). SQLite cannot change a CHECK in place, so the file copies every
  row into a new table, drops the old one and renames. No foreign key points
  at the table. Adds an index on `(flagship, released_at)`.
- Risk: the copy keeps every old column and row, so an old Worker reads the
  table unchanged. The new Worker writes the new columns, so it must deploy
  after this file; the deploy applies migrations first. The table holds a few
  thousand rows, so the copy is one quick statement.
- Rollback: roll the Worker back; the old Worker works on the new table. To
  remove the history rows, `DELETE FROM model_releases WHERE key LIKE
  'epoch:%';` (rows merged into `hf:`/`openrouter:` keys keep only extra
  columns the old Worker ignores). To restore the old shape, rebuild the
  table again without the new columns.

## 0102_model_anyrouter.sql

- Change: adds `model_releases.anyrouter_id` (TEXT, nullable), the id
  AnyRouter's public catalog lists a model under. The `model-anyrouter`
  ingest step fills it; `/api/models` turns it into `anyrouter_url`
  (ALGORITHM.md §8b, "AnyRouter page").
- Risk: additive; an old Worker ignores the column. The new Worker reads and
  writes it, so it must deploy after this file; the deploy applies migrations
  first. The column is NULL until the first ingest run after the deploy.
- Rollback: roll the Worker back, then `ALTER TABLE model_releases DROP COLUMN
  anyrouter_id;`. The ids are matched again on a later run.

## 0103_model_announcement.sql

- Change: adds `model_releases.announcement_url` (TEXT, nullable), the lab's
  own release post for a model. The `model-announcements` ingest step fills it
  from `source_url` on the lab's official hosts, or from the earliest stored
  item there that names the model; `/api/models` returns it (ALGORITHM.md §8b).
- Risk: additive; an old Worker ignores the column. The new Worker reads and
  writes it, so it must deploy after this file; the deploy applies migrations
  first. The column is NULL until the first ingest run after the deploy.
- Rollback: roll the Worker back, then `ALTER TABLE model_releases DROP COLUMN
  announcement_url;`. The links are found again on a later run.

## 0104_paper_sources.sql

- Change: adds the `paper_sources` table (one row per paper, source kind and
  url, the `facts` of one public source as JSON) and the columns
  `papers.dossier_at` and `papers.dossier_due`, and the index
  `idx_papers_listed` on `papers(listed_on DESC, upvotes DESC)` for the
  14-day trend window. The `paper-dossier` ingest
  step fills them (ALGORITHM.md §10e, "Paper dossier").
- Risk: additive; an old Worker ignores the table and the columns. The new
  Worker reads and writes them, so it must deploy after this file; the deploy
  applies migrations first. The table is empty until the first ingest run after
  the deploy, and that run sweeps at most 3 papers.
- Rollback: roll the Worker back, then `DROP TABLE paper_sources;`, `DROP INDEX
  idx_papers_dossier_due;`, `DROP INDEX idx_papers_listed;`, `ALTER TABLE papers DROP COLUMN dossier_due;` and
  `ALTER TABLE papers DROP COLUMN dossier_at;`. Later sweeps rebuild the rows
  from the public sources.

## 0105_model_benchmarks.sql

- Change: adds `model_benchmarks` (one score per model, benchmark and source:
  `card`, `epoch`, `aa`), `benchmark_source_rows` (every row a leaderboard
  source gave, matched or not) and `benchmark_sync` (last download per source).
  The model-benchmarks ingest step fills the tables; `/api/models`,
  `/api/models/compare`, `/api/models/leaderboard` and `/api/models/pareto`
  read them (ALGORITHM.md §8b, "Benchmarks"). `model_releases.benchmarks`
  (migration 0099) stays so the Worker running during the deploy keeps working;
  nothing reads it after this deploy, and a later migration drops it.
- Risk: additive. An older Worker ignores the new tables.
- Rollback: roll the Worker back, then
  `DROP TABLE IF EXISTS model_benchmarks; DROP TABLE IF EXISTS benchmark_source_rows; DROP TABLE IF EXISTS benchmark_sync;`
## 0106_item_tags.sql

- Change: adds `item_tags` (one row per story, facet and value: entity,
  kind, modality, topic, audience, region) with indexes on
  `(facet, value, day)` and `(day, facet)`. Ingest and rescore write it;
  `/api/tags`, trend velocity and the rank query read it (ALGORITHM.md,
  "Content tags"). `items.tags` is unchanged and still written.
- Risk: additive. An older Worker ignores the table. The new Worker's rank
  query reads `item_tags` through a subquery, so it must deploy after this
  file; the deploy applies migrations first. Stories ingested before the
  deploy have no rows until `scripts/content-tags-backfill.ts` is applied
  (owner step); until then they rank with kind weight 1, as before.
- Rollback: roll the Worker back, then `DROP TABLE IF EXISTS item_tags;`.
  The backfill script rebuilds every row from `items`.

## 0107_model_specs_source.sql

- Change: adds `model_releases.context_source` (TEXT, nullable),
  `config_checked_at` and `catalog_checked_at` (INTEGER, nullable). The `model-specs` ingest step fills
  `context_tokens` and the two prices from OpenRouter's and AnyRouter's catalogs
  and from a repo's `config.json`, and records where a window came from and when
  a config was read (ALGORITHM.md §8b, "Context window and price").
  `catalog_checked_at` limits the catalog fetches to once a day for rows no
  catalog names.
- Risk: additive; an old Worker ignores the columns. The new Worker reads and
  writes them, so it must deploy after this file; the deploy applies migrations
  first. Nothing is filled until the first ingest run after the deploy.
- Rollback: roll the Worker back, then `ALTER TABLE model_releases DROP COLUMN
  context_source;`, `ALTER TABLE model_releases DROP COLUMN
  config_checked_at;` and `ALTER TABLE model_releases DROP COLUMN
  catalog_checked_at;`. The filled values stay and are refilled on a later run.

## 0108_paper_thumbnails.sql

- Change: adds `papers.thumbnail_url`, `thumbnail_source` ('figure', 'hf' or
  'repo') and `thumbnail_at`. The `paper-dossier` step writes them (a paper's
  first arXiv figure, else its Hugging Face card, else its repo's social
  preview); `/api/papers`, `/api/papers/:date` and `/api/paper-thumb/:id`
  read them (ALGORITHM.md §10e, "Paper thumbnails").
- Risk: additive. An older Worker ignores the columns. The new Worker selects
  them, so it must deploy after this file; the deploy applies migrations first.
  Papers swept before the deploy have no picture until the step reaches them
  or `scripts/paper-thumbnails.ts --sql` is applied (owner step); until then
  the clients draw the title-initials tile.
- Rollback: roll the Worker back, then
  `ALTER TABLE papers DROP COLUMN thumbnail_at; ALTER TABLE papers DROP COLUMN thumbnail_source; ALTER TABLE papers DROP COLUMN thumbnail_url;`.
  The step and the script rebuild the values. Objects the proxy wrote to
  `OG_CACHE` under `paper-thumb/` are harmless and can stay.

## 0109_paper_trend_days.sql

- Change: adds `paper_trend_days` (one row per paper and UTC day: trend
  score and rank, top ranks only) and `paper_decks` (one Deck JSON per paper
  and language). The `paper-dossier` step writes the day's trend rows once a
  day with `ON CONFLICT DO NOTHING`; /papers reads both tables for the
  sparkline and the deck figures.
- Risk: additive. An older Worker ignores both tables. `paper_decks` starts
  empty: nothing writes it until the deck step lands, and /papers shows
  papers without a deck until then.
- Rollback: roll the Worker back, then
  `DROP TABLE IF EXISTS paper_trend_days; DROP TABLE IF EXISTS paper_decks;`.
  Trend days cannot be rebuilt: the inputs of a past day are not kept.

## 0110_user_prefs.sql

- Change: new table `user_prefs`, one row per signed-in iPhone reader with
  the app's preference document. Written and read by `GET/PUT /api/me/prefs`;
  the Clerk `user.deleted` webhook deletes the row.
- Order: before the Worker that serves `/api/me/prefs`. A Worker that runs
  first answers that route with 500 and the Clerk webhook's `user.deleted`
  with 500 (Svix redelivers, so the delete lands once the table exists). The
  app keeps its local copy and retries; nothing else reads the table.
- Rollback: roll the Worker back, then `DROP TABLE IF EXISTS user_prefs;`.
  Readers keep their preferences on each device; a device signed in later
  uploads its own copy again. What only one device had uploaded is lost from
  the account, not from that device.

## 0111_agent_review.sql

- Change: new tables `agent_runs` (one row per Claude review run, keyed by
  the GitHub run id) and `agent_actions` (one row per proposed fix, unique per
  run, kind and target), with an index each. Written only through the admin
  MCP tools `start_agent_run`, `finish_agent_run`, `propose_fix`,
  `apply_fix` and `undo_fix` (ALGORITHM.md "Review agent").
- Risk: additive; an old Worker ignores both tables. Nothing writes them until
  the owner turns the workflow on. An applied fix changed `items.summary_en`
  or `translations.title`/`summary`; its row holds the text it replaced.
- Rollback: first undo any applied fix you want reverted (Undo in /data, or
  `undo_fix`), since the "before" text lives only in `agent_actions`. Then roll
  the Worker back and `DROP TABLE IF EXISTS agent_actions; DROP TABLE IF EXISTS
  agent_runs;`.

## 0112_submission_anonymous_id.sql

- Change: adds nullable `submissions.anonymous_id` and
  `idx_submissions_anonymous_id`. `POST /api/contribute` stores the iPhone
  install id on a suggestion sent without a Clerk session. A later signed-in
  post with the same id sets `user_id` on rows that still have none.
- Risk: additive. An old Worker ignores the column. New rows keep `user_id`
  null until a sign-in links them. The index is only a lookup.
- Rollback: roll the Worker back, then
  `DROP INDEX IF EXISTS idx_submissions_anonymous_id;` and
  `ALTER TABLE submissions DROP COLUMN anonymous_id;`.
  Suggestions already stored stay. Dropping the column forgets which install
  sent them, so a later sign-in cannot attach those rows.

## 0113_hn_discussion_url.sql

- Change: inserts one `discussion` row per published `source_id = 'hn'` story
  that has no `news.ycombinator.com/item` URL yet. The URL is
  `https://news.ycombinator.com/item?id=` plus the numeric `external_id`.
  `items.url` stays the article. Position is one past the story's last source.
- Risk: additive. An old Worker ignores the extra row. The feed uses it only
  as the HN link next to the article host. A story that already has a thread
  URL is skipped.
- Rollback: roll the Worker back if you also want the link gone from the page,
  then delete the rows this migration added:
  `DELETE FROM item_sources WHERE kind = 'discussion' AND author IS NULL AND quote IS NULL AND url LIKE 'https://news.ycombinator.com/item?id=%' AND position = (SELECT MAX(s.position) FROM item_sources s WHERE s.item_id = item_sources.item_id);`
  That can also remove a later ingest row that happens to match. Prefer leaving
  the rows: they are the real comment threads.

## 0114_submission_origin.sql

- Change: adds `submissions.origin` (`TEXT NOT NULL DEFAULT ''`), nullable
  `origin_detail` and `idx_submissions_origin`. Each suggestion records the
  surface it came from as a dotted path (`ios.share`, `web`, `email.forward`),
  and the server-written detail (client, version, mailbox, from domain) as
  JSON.
- Risk: additive. An old Worker ignores the columns and the default keeps
  every insert valid. The index is only a lookup. The admin queue reads both
  columns, so it shows `—` for rows written before the migration.
- Rollback: roll the Worker back, then
  `DROP INDEX IF EXISTS idx_submissions_origin;`,
  `ALTER TABLE submissions DROP COLUMN origin_detail;` and
  `ALTER TABLE submissions DROP COLUMN origin;`.
  Suggestions already stored stay; dropping the columns forgets where they
  came from.

## 0115_model_announcement_image.sql

- Change: adds `model_releases.announcement_image_url` (TEXT, nullable), the
  `og:image` of `announcement_url`. The `model-announcements` ingest step reads
  that page and stores the URL. `/api/models` returns it (ALGORITHM.md §8b,
  "Official post"). The column is the image URL only. The bytes are not stored.
- Risk: additive. An old Worker ignores the column. The new Worker reads and
  writes it, so it must deploy after this file; the deploy applies migrations
  first. The column is NULL until a later ingest run reads the page. A failed
  fetch leaves it NULL.
- Rollback: roll the Worker back, then `ALTER TABLE model_releases DROP COLUMN
  announcement_image_url;`. The URLs are read again from the announcement pages
  on a later ingest run.

## 0116_model_profile.sql

- Change: adds nullable `model_releases.description` and
  `model_releases.reasoning`. A listing's own text and a reasoning level stated
  on the name are stored there. A later catalog read fills a blank and does not
  replace a value already stored.
- Risk: additive. An old Worker ignores both columns. The new Worker reads them
  on `/api/models`, so it must deploy after this file; the deploy applies
  migrations first. Both stay NULL until a listing states them.
- Rollback: roll the Worker back, then `ALTER TABLE model_releases DROP COLUMN
  reasoning;` and `ALTER TABLE model_releases DROP COLUMN description;`. The
  text is read again from the listings on a later ingest run.

## 0117_lab_blog_sources.sql

- Change: upserts four source rows: `qwen-blog`, `stability-ai`,
  `cohere-changelog`, `replicate-blog`. It updates name, type and config, and
  never writes `enabled`.
- Risk: those sources start fetching on the next ingest run and their items
  enter ranking, email and Telegram. An official post whose title names a model
  can become that model's announcement picture.
- Rollback (preferred, keeps history): switch them off. Ingest respects the
  `enabled` flag and the seed never turns it back on.
  `UPDATE sources SET enabled = 0 WHERE id IN ('qwen-blog','stability-ai','cohere-changelog','replicate-blog');`
- Rollback (full): delete the rows only if no item references them.
  `SELECT COUNT(*) FROM items WHERE source_id IN ('qwen-blog','stability-ai','cohere-changelog','replicate-blog');`
  must be 0, otherwise use the disable statement. Then
  `DELETE FROM sources WHERE id IN ('qwen-blog','stability-ai','cohere-changelog','replicate-blog');`
- Note: the runtime seed upserts from `worker/sources/catalog.ts`. Deleting a
  row that is still in the catalog only lasts until the next ingest. Remove it
  from the catalog in the same change.

## Worker migration tag v2 (Durable Object `StoryAgent`, no D1 file)

- Change: `wrangler.toml` creates the SQLite-backed class `StoryAgent`, one
  object per reader who asks about a story. No object exists while
  `AGENT_ENABLED` is not `"true"`.
- Risk: Cloudflare refuses `wrangler rollback` to a version from before a
  Durable Object migration. The automatic rollback in `deploy-web.yml` cannot
  work for the one deploy that applies this tag: if its smoke fails, fix
  forward or revert the code and deploy again, keeping the `v2` entry, the
  binding and the exported class. Later deploys roll back as usual.
- Rollback: set `AGENT_ENABLED = "false"` and deploy. Readers can still read
  and delete their history. To remove the class and every stored chat, ship a
  new tag with `deleted_classes = ["StoryAgent"]`; that cannot be undone.

## Human steps

These notes are untested against production. Confirming a Time Travel
timestamp and running any destructive statement needs an operator with D1
access; nothing here runs from CI.

## 0118_semantic.sql

- Change: adds five tables for embeddings: `semantic_usage` (daily caps),
  `story_vectors` (what Vectorize holds), `semantic_pairs` (shadow data),
  `story_similar` (related stories by meaning) and `semantic_searches` (result
  ids of recent searches, keyed by a hash).
- Risk: additive. An old Worker ignores the tables. The new one writes them
  only while a `SEMANTIC_*` var is on. All ship `"off"`.
- Rollback: set the `SEMANTIC_*` vars to `"off"` or roll the Worker back, then
  `DROP TABLE IF EXISTS semantic_searches; DROP TABLE IF EXISTS story_similar;
  DROP TABLE IF EXISTS semantic_pairs; DROP TABLE IF EXISTS story_vectors;
  DROP TABLE IF EXISTS semantic_usage;`. Nothing else reads them. Delete the
  Vectorize index too, or a later run could not tell which vectors it holds.

## 0119_ab_counts.sql

- Change: adds `ab_counts`, daily totals for the website's design tests.
- Risk: additive. An old Worker ignores the table. The new one answers 204
  when a write fails, so readers see nothing.
- Rollback: roll the Worker back, then `DROP TABLE IF EXISTS ab_counts;`. Only
  the "Design tests" card on `/data?tab=audience` reads it.

## 0120_read_cost_indexes.sql

- Change: adds eight indexes and no table or column: seven partial indexes on
  `items` for the X posts of a model page and the ingest backfill queues, and
  one on `model_releases (org, name, released_at)`.
- Risk: additive. Old and new Workers run with or without them, only reading
  more rows without. Creating them reads `items` once per index.
- Rollback: `DROP INDEX IF EXISTS idx_items_x_posts; DROP INDEX IF EXISTS
  idx_items_queue_score; DROP INDEX IF EXISTS idx_items_queue_media; DROP INDEX
  IF EXISTS idx_items_queue_summary; DROP INDEX IF EXISTS
  idx_items_queue_en_summary; DROP INDEX IF EXISTS idx_items_empty_en_summary;
  DROP INDEX IF EXISTS idx_items_vi_source; DROP INDEX IF EXISTS
  idx_model_releases_org;`.

## 0121_anyrouter_model_price.sql

- Change: rewrites data. Sets `price_in_per_m` and `price_out_per_m` to NULL on
  `model_releases` rows priced above $500 in or $1,000 out per 1M tokens. On
  2026-12-23 that was 19 of 631 priced rows, all from AnyRouter and stored
  1,000,000 times too high.
- Risk: those models show no price until the `model-specs` step finds one on
  OpenRouter. No row with a real price is touched: the highest is $60 in and
  $200 out. An old Worker could store one more wrong price for a model it first
  sees between the migration and the deploy.
- Rollback: none needed. The cleared prices were wrong. To see them, read
  `model_releases` from a Time Travel bookmark taken before the migration.

## 0122_lab_announce_sources.sql

- Change: upserts five source rows: `gemini`, `deepseek-updates`,
  `ibm-research`, `thinking-machines`, `bfl`. It updates name, type and config,
  and never writes `enabled`.
- Risk: those sources start fetching on the next ingest run and their items
  enter ranking, email and Telegram. An official post whose title names a model
  can become that model's announcement picture.
- Rollback (preferred, keeps history): switch them off. Ingest respects the
  `enabled` flag and the seed never turns it back on.
  `UPDATE sources SET enabled = 0 WHERE id IN ('gemini','deepseek-updates','ibm-research','thinking-machines','bfl');`
- Rollback (full): delete the rows only if no item references them.
  `SELECT COUNT(*) FROM items WHERE source_id IN ('gemini','deepseek-updates','ibm-research','thinking-machines','bfl');`
  must be 0, otherwise use the disable statement. Then
  `DELETE FROM sources WHERE id IN ('gemini','deepseek-updates','ibm-research','thinking-machines','bfl');`
- Note: the runtime seed upserts from `worker/sources/catalog.ts`. Deleting a
  row that is still in the catalog only lasts until the next ingest. Remove it
  from the catalog in the same change.

## 0123_item_opens.sql

- Change: creates two empty tables, `item_opens` (opens of a story by a
  person, and opens not sure yet) and `page_views` (daily page totals by
  type: person, bot, not sure). Nothing is copied from `item_reads`.
- Risk: none for the Worker before it, which reads neither table. The Worker
  after it reads `item_opens` in the feed, day, story and public queries, so
  the migration must be applied first. The deploy does that.
- Rollback: deploy the earlier Worker and leave the tables. Drop them only
  when the public counts may be lost: they are not stored anywhere else.
  `DROP TABLE item_opens;` and `DROP TABLE page_views;`

## 0124_paper_copy_tries.sql

- Change: creates one empty table, `paper_copy_tries`: how many times our check
  refused a day's paper explanation, and why.
- Risk: none for the Worker before it, which does not read the table. The
  Worker after it joins the table when it builds the Paper of the day, so the
  migration must be applied first. The deploy does that.
- Rollback: deploy the earlier Worker and leave the table. `DROP TABLE
  paper_copy_tries;` loses only the count of tries.

## 0125_story_cards.sql

- Change: creates one empty table, `story_cards`: the brief's headline, summary,
  extra detail and key facts for a story, per language.
- Risk: none for the Worker before it, which does not read the table. The
  Worker after it reads the table in the homepage and `/api/feed` queries, so
  the migration must be applied first. The deploy does that.
- Rollback: deploy the earlier Worker and leave the table. `DROP TABLE
  story_cards;` loses the cards; the step writes new ones for the brief's
  stories only (at most 4 calls a run).
