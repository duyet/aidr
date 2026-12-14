# Cloudflare cost and performance, 2026-12-10

Status (2026-12-14, ecb98a80): IN FLIGHT. CF cost lane (perf/cf-cost); not audited in the 2026-12-14 sweep.

Read-only measurements of production. Every figure is marked **measured** (Cloudflare analytics, D1, the live site) or **estimate**. Windows: 30 days = 2026-11-10 to 12-09, 7 days = 12-03 to 12-09.

## Short answer

- aidr costs about **$4 to $5 a month** on Cloudflare beyond the shared $5 plan fee (estimate). Money is not the problem.
- No rewrite, Rust or other. CPU is $1.91 of that (estimate), so even a free runtime would save about $2.
- The biggest user-facing problem is **feed thumbnails**: the 8 newest pictured stories were all redirected to the full publisher image (measured 12-10), 622 KB for a 48 px box on the first. The cause is most likely the Images Free quota (5,000 unique transformations a month). It needs your decision.

## Production is not on the AI;DR account

The task named account `18bb51be…` (AI;DR). Production runs on `7df185a1…`: the `aidr.today` zone, today's `aidr` deploy, master's `wrangler.toml` and `deploy-web.yml` are all there (measured). The move to AI;DR lives only on the unmerged branch `chore/new-cf-account` (2026-10-28).

The AI;DR account still holds a copy from that day: Workers `aidr` and `aidr-email`, D1 `aidr` (72 MB), R2 `aidr-og`, KV `aidr-HTML_CACHE` and a probe workflow. It had **no Worker invocations in 30 days** (measured), so it runs no second pipeline. Delete it or finish the move. Nothing was changed.

## Usage and cost

aidr only. Other Workers share account `7df185a1…` and already use more than the included Workers requests, CPU and D1 writes, so aidr's use is priced at the margin. List prices, from the Cloudflare docs on 2026-12-10.

| Item                                              | 30 days (measured)                    | Cost per month (estimate)     |
| ------------------------------------------------- | ------------------------------------- | ----------------------------- |
| Workers requests, cache hits included (they bill) | 3.91M (1.64M ran the Worker)          | $1.17                         |
| Workers CPU                                       | 95.4M ms                              | $1.91                         |
| D1 rows read                                      | 1.24B                                 | $0 (account is inside 25B)    |
| D1 rows written                                   | 1.05M                                 | $1.05                         |
| D1 storage                                        | 145 MB                                | $0.11                         |
| R2 `aidr-og`                                      | 2.1 GB, 18K writes, 89K reads         | under $0.15                   |
| Durable Object (ingest alarm)                     | 13K requests, 16 KB                   | $0                            |
| Workflow `news-ingest`                            | 1,380 runs; CPU is inside the CPU row | $0 (under the step allowance) |
| Images binding                                    | 44,940 calls, 0 billable              | $0 (Free plan)                |
| Workers Logs                                      | 5% sample                             | $0 expected                   |
| Email Sending                                     | 67 delivered                          | not priced                    |

Cache: 57% of requests were Workers Cache hits over 30 days, 65% over 7 days (measured). KV is not bound by aidr. Analytics Engine `aidr_usage` is on.

### What could not be read

- **The invoice and plan**: the subscriptions API returns `10000 Authentication error` on both accounts. The token needs **Billing: Read**. Paid is inferred from p99 CPU of 340 ms with no CPU-limit errors.
- **Zone analytics** (paths, bandwidth): needs **Zone Analytics: Read**.

### LLM spend

`llm_calls` holds 7 days (5,330 calls), and `cost_usd` is NULL on every row (measured), so the call log cannot answer this. The gateway's `aidr` key records 28,316 requests this month and **$0.03** of usage. Spend on your own upstream keys (TypeSafe Jev, OpenAI) is not visible. If `gpt-5.6-luna` TL;DR runs are billed at the `wrangler.toml` figure of about $0.005 a run, that is about $1 a month (estimate).

Waste that costs time rather than money (measured, 7 days): `gemma-latest` succeeded on 188 of 1,139 translate calls at 27 s average, and `glm-latest` on 0 of 31 cluster calls. Gemma-first is your 11-07 directive, so the chain is unchanged.

## Where CPU goes

7 days of sampled invocation logs (5%, 19,691 events), measured.

| Route           | Share of CPU | p50                  | p99      |
| --------------- | ------------ | -------------------- | -------- |
| Story page SSR  | 49%          | 59 ms                | 232 ms   |
| Home SSR        | 17%          | 192 ms               | 707 ms   |
| `/api/feed`     | 5%           | 36 ms                | 304 ms   |
| Day page        | 5%           | 158 ms               | 560 ms   |
| Thumbnails      | 5%           | 15 ms                | 84 ms    |
| `/sign-in`      | 5%           | 36 ms                | 147 ms   |
| OG images       | 4%           | 8 ms                 | 1,357 ms |
| Ingest workflow | 5%           | 2.4 s per invocation | 5.5 s    |

All fetches: p50 24 ms, p90 118 ms, p99 340 ms. Verified bots (AI, search, previews) are about 30% of fetch CPU.

**Only a cache HIT saves CPU.** A stale or R2 serve renders again in `waitUntil` on the same invocation (measured, 2 days):

| Page  | HIT  | STALE  | R2     | MISS   | HIT share of Worker-served |
| ----- | ---- | ------ | ------ | ------ | -------------------------- |
| Home  | 2 ms | 217 ms | 196 ms | 232 ms | 6%                         |
| Story | 1 ms | 63 ms  | none   | 56 ms  | 4%                         |

Workers AI and AI Gateway are not bound by aidr. LLM calls go to AnyRouter.

## Where D1 time goes

7 days, 3,100 s of D1 query time (measured). Rows read cost nothing here, so this is latency.

| Query                                                                            | Calls       | Time    | Rows read | State                                   |
| -------------------------------------------------------------------------------- | ----------- | ------- | --------- | --------------------------------------- |
| Lookups of a few stories by id (feed items, public digest, merged official rows) | about 5,600 | 1,100 s | 63M       | fixed in current code                   |
| Feed list, newest first                                                          | 13,689      | 306 s   | 56M       | open: also computes read counts per row |
| Run history list, old order expression                                           | 329         | 157 s   | 2.7M      | fixed (`verify-aidr`)                   |
| Previous source streaks                                                          | 263         | 148 s   | 1.9M      | fixed                                   |
| Feed list, second variant                                                        | 4,537       | 81 s    | 12M       | open                                    |
| Sitemap months                                                                   | 249         | 69 s    | 11M       | open: low value                         |

The by-id fix is one character per query. With `status = 'published'` indexable, SQLite read every published story through a status index to find 8 of them. `+status` makes it seek the ids.

## Rewrite, including Rust

Not justified.

- CPU is $1.91 a month (estimate). A rewrite cannot save more than that.
- 66% of CPU is React SSR of story and home pages. Rust would mean rewriting the UI, not a hot loop. Image rendering already runs as WASM, and story share cards already render in GitHub Actions.
- Time spent waiting on D1, publishers and LLMs is not CPU. A different language does not change it.
- The cheaper levers are fewer renders (cache) and smaller pages. The home HTML is 677 KB and the feed JSON 530 KB uncompressed (measured).

## Changed in this pass

Committed, **not deployed**. Production effect is unmeasured until the next deploy.

| Change                                                                              | Before (measured)                                                                                             | After                                                                                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| GET/HEAD on `aidr.today:8443` and other ports get a 301 to the canonical URL        | 10.6% of fetches and 12.5% of fetch CPU                                                                       | cheap redirect. Real saving is lower, because crawlers then fetch the canonical page (estimate). Billed requests rise slightly |
| A thumbnail that loads but will not resize stays 6 hours at the edge, not 5 minutes | the whole source downloaded again every 5 minutes per location                                                | at most once per 6 hours per location                                                                                          |
| Previous source-streak query filters with `instr`, so D1 uses the order index       | 7,580 rows, 155 ms                                                                                            | 1 row, 0.2 ms (measured on production D1)                                                                                      |
| `verify-aidr` run queries use the indexed expression                                | 4,423 rows, 11 ms                                                                                             | 49 rows, 0.2 ms (measured), same results                                                                                       |
| By-id lookups seek the primary key (`+status`)                                      | 11,548 rows, 25 ms (public digest, 8 ids); 11,580 (feed items); 10,892, 192 ms (merged rows); 11,540 (images) | 24, 56, 24 and 16 rows, about 1 ms, same results (measured on production D1)                                                   |

No migration was needed. No ranking, prompt or model change. Local SQLite already used the index for the old streak query, so that test case cannot reproduce D1's plan, and the proof is the D1 `rows_read`. The by-id plan does reproduce locally and `by-id-query-plan.test.ts` guards it.

## Baseline

`pnpm --filter @aidr/web run bench:cf -- --samples 7 --usage`, from one client, before any deploy (measured).

| Surface          | TTFB p50 | TTFB p95 | Bytes  | Note                              |
| ---------------- | -------- | -------- | ------ | --------------------------------- |
| Home `/`         | 134 ms   | 373 ms   | 677 KB |                                   |
| Home `?lang=en`  | 149 ms   | 236 ms   | 668 KB |                                   |
| Story            | 356 ms   | 1,258 ms | 63 KB  |                                   |
| Story `?lang=en` | 278 ms   | 835 ms   | 63 KB  |                                   |
| `/api/feed`      | 125 ms   | 358 ms   | 530 KB | total p50 729 ms                  |
| `/api/public`    | 98 ms    | 471 ms   | 30 KB  |                                   |
| OG image         | 271 ms   | 528 ms   | 58 KB  |                                   |
| Thumbnail        | 215 ms   | 720 ms   | 622 KB | 302 to the publisher: not resized |

Thumbnails resized among the 8 newest pictured stories: **0 of 8** (measured 12-10).

Usage per day, 7-day average: 192K requests, 3.17M CPU ms, 46M D1 rows read, 37K written, 0 errors, 65% cache hits.

Analytics Engine shows 32% of thumbnail requests resized over those 7 days. Do not track that number. It counts only requests that reached the Worker, and a resized image is cached for 7 days while a failure was cached for 5 minutes. The benchmark asks the live site instead.

## Improving over time

`.github/workflows/live-budget.yml` now also runs `apps/web/scripts/cf-benchmark.ts` daily. A broken budget opens one issue, updates it daily and closes it on a clean run. It needs no new secret.

- **It will open an issue on its first run** because of the thumbnails.
- The CI `CLOUDFLARE_API_TOKEN` is assumed to be the local one that `sync-env` uploads. If it cannot read analytics, the issue says "usage unreadable".
- The issue is public and shows aidr's own request, CPU and row counts.

There is no automatic migration or automatic code change. Indexes and queries still go through review: the issue names the number that moved.

## Next steps

1. **Thumbnails (your call).**
   - Paid: Images Paid includes the first 5,000 unique transformations a month, then $0.50 per 1,000 (Cloudflare pricing page). About 3,500 stories with a picture were published in 30 days (measured), so this is likely $0 to $10 a month (estimate). It removes the hard stop.
   - Free: resize only recent stories, so crawlers of old pages stop spending the quota. Old stories keep the publisher image, as they do today.
   - Free, more work: pre-render thumbnails to R2 in CI, like the story share cards.
2. **Render fewer pages.** This is the main CPU and latency lever. Read `plans/architect-edge-cache.md` first.
   - Stories: crawlers walk the long tail (1,781 distinct stories in 2,307 sampled requests, measured), so most requests find no copy. A longer-lived global R2 copy or a pre-render for settled stories would help. A better stale policy alone would not.
   - Home: 167 of 301 sampled renders are `?tag=` views. Each is its own cache key, and the global R2 tier skips them (`isGloballyCachedKey`).
3. **Smaller home HTML and feed JSON.** This is what readers feel.
4. **`/sign-in` for verified bots.** AI crawlers fetch it despite `robots.txt`. A cheap 403 would save about 3% of CPU (estimate).
5. **`workflow_runs` is never pruned**: 34 MB of the 145 MB database.
6. **`/null`**: headless clients request it as an image (0.5% of CPU). No source was found in the app code.
7. **AI;DR account**: delete the stale copy or finish the move.

## Re-measured 2026-12-14

Branch `perf/cf-cost`. Read-only: Cloudflare GraphQL analytics, `wrangler d1 insights`, Workers Observability events, remote D1 `SELECT`s. Windows: 30 days = 11-14 to 12-14, 7 days = 12-07 to 12-14. This section builds on the baseline above and on `plans/cache-scale-2026-12.md` and `plans/architect-edge-cache.md`, whose changes are in master (the edition purge reports `purge on record: yes`). It does not redo them.

### Prices

Workers Paid: requests 10M included, then $0.30 per million. CPU 30M ms included, then $0.02 per million ms. A Workers Cache hit bills as a request and costs no CPU. Static asset requests are free (source: https://developers.cloudflare.com/workers/platform/pricing/, read 2026-12-14).

D1 Paid: rows read 25B included, then $0.001 per million. Rows written 50M included, then $1.00 per million. Storage 5 GB included, then $0.75 per GB-month. An index write counts as a row written (source: https://developers.cloudflare.com/d1/platform/pricing/, read 2026-12-14).

### Which items are at the margin

The account (`7df185a1…`, shared with the AnyRouter Workers) over 30 days, measured with GraphQL and no script filter:

| Item               | Account total           | Included | aidr is priced at                                |
| ------------------ | ----------------------- | -------- | ------------------------------------------------ |
| Worker invocations | 17.1M (plus cache hits) | 10M      | the margin: $0.30 per million                    |
| Worker CPU         | 414.9M ms               | 30M      | the margin: $0.02 per million ms                 |
| D1 rows written    | 72.4M                   | 50M      | the margin: $1 per million                       |
| D1 rows read       | 10.7B                   | 25B      | **$0**: a cheaper query saves latency, not money |
| D1 storage         | aidr 158 MB             | 5 GB     | $0 (inside the included 5 GB)                    |

The cost report's claim that the account is past its allowances holds for requests, CPU and writes, and does not hold for rows read.

### Usage and cost, aidr only

| Driver                          | 7 days (measured)        | 30 days (measured) | Cost per 30 days at the margin (estimate)             | Share | Source                                  |
| ------------------------------- | ------------------------ | ------------------ | ----------------------------------------------------- | ----- | --------------------------------------- |
| Billed requests (hits included) | 1.68M (240K a day)       | about 7.2M         | $2.16                                                 | 41%   | `bench:cf --usage`, 7-day average       |
| Worker invocations              | 534K (76K a day)         | 1.80M              | included in the line above                            |       | GraphQL `workersInvocationsAdaptive`    |
| Worker CPU                      | 22.0B us = 22.0M ms      | 95.8M ms           | $1.92                                                 | 37%   | same; p50 13.8 ms, p99 336 ms, 0 errors |
| D1 rows written                 | 324K (46K a day, rising) | 1.11M              | $1.11                                                 | 21%   | `d1AnalyticsAdaptiveGroups`             |
| D1 rows read                    | 322M (46M a day)         | 1.36B              | $0                                                    | 0%    | same                                    |
| D1 storage                      |                          | 158 MB             | $0 (the $0.12 list price is inside the included 5 GB) | 0%    | `size_after` of a D1 query              |
| Total                           |                          |                    | about $5.2                                            |       |                                         |

Changes against the 12-10 baseline: requests a day 192K to 240K, CPU 3.17M to 3.03M ms a day, rows written 37K to 46K, cache hit share 65% to 59%, rows read flat at 46M. Deploys fail to explain the hit share: see below.

No single item can save more than about $2 a month. A change that removes a tenth of a driver is worth 10 to 20 cents. This section lists what the numbers allow, and says where a number is too small to act on.

### Where Worker CPU goes now

About 7,600 sampled invocation events (5% sample) over about 42 hours, capped at 2,000 events per 6-hour window. The share is a share of sampled CPU, measured.

| Route                | Events | Share of CPU | p50    | p99      |
| -------------------- | ------ | ------------ | ------ | -------- |
| Story page `/{id}`   | 2,745  | 41.5%        | 9 ms   | 206 ms   |
| OG image `/api/og/*` | 281    | 12.8%        | 12 ms  | 1,241 ms |
| Home `/`             | 339    | 7.5%         | 8 ms   | 532 ms   |
| Thumbnails           | 989    | 5.3%         | 9 ms   | 59 ms    |
| Ingest workflow      | 6      | 5.1%         |        |          |
| Day pages `/date/*`  | 176    | 4.2%         | 17 ms  | 475 ms   |
| `/api/feed`          | 161    | 3.6%         | 47 ms  | 260 ms   |
| `/sign-in`           | 180    | 3.3%         | 40 ms  | 187 ms   |
| `/api/story/{id}.md` | 795    | 3.0%         | 9 ms   | 37 ms    |
| `/feed.xml`          | 45     | 2.8%         | 141 ms | 469 ms   |

- The story page p50 fell from 59 ms to 9 ms since the 12-10 report. 20% of story hits still run over 40 ms: those are renders. `aidr-static-pages` (the static pre-render job) is in production and is 10% of story CPU. Story pages belong to that lane, so this branch does not touch them.
- OG: 49 of 281 sampled requests rendered (over 100 ms, 620 ms each on average) and make 91% of OG CPU. 59% were a 302 to the stored card. A render happens once per story, then R2 keeps the PNG. It is bounded by the number of new stories a day.
- The ingest alarm is every 30 minutes, 48 runs a day. In the sample the workflow is 5.1% of CPU (about 2.2 s a run).
- Visitors that identify as a browser are 56% of CPU. The verified-bot classes (search, AI crawler, AI search, preview) add 19%.

### Page cache states (Worker-run page requests, 3 days, scaled from the 5% sample)

MISS 49,360, R2 29,880, STALE 5,660, HIT 5,300.

**Whether deploys cause the misses is inconclusive.** There were 5 to 23 successful deploys a day. These counts are page requests that already reached the Worker, so a cold edge cache shows up as more of them, not as a higher MISS share. In the 28 hours (of the last 3 days) with a deploy in them or just before, 1,332 reached the Worker an hour, 501 of them served from R2 and the MISS share was 52%. In the 45 hours without one, 1,188 an hour, 356 from R2, MISS share 56%. That is +12% requests and +41% R2 serves in deploy hours. Deploys cluster in working hours, so time of day confounds it. A proper test would compare invocations per UTC hour on days with and without a deploy. `cache.cross_version_cache = true` stays an owner decision (`plans/cache-scale-2026-12.md`, decision 2), and nothing here changes it.

### Which public GET routes are cached

Every public edition and archive route already sends `Cache-Control` with `s-maxage` (`src/lib/edge-cache.ts`, `edge-policy.ts`, `system-api.ts`, `day-archive.ts`, `locale-response.ts`, the route files). Bare `/` and `/{id}` without `?lang=` are private by design (the language comes from a cookie). `[cache] enabled = true` is set in `wrangler.toml`. `/sign-in` is the one hot public page with no shared lifetime. Its 3.3% of CPU is $0.06 a month, so it is left.

### D1: top queries, 7 days

`wrangler d1 insights DB --time-period 7d`. Rows read cost $0 here. The time column is latency on a cache fill.

| Query                                                                | Calls   | Rows read | D1 time | Call site                               | State                               |
| -------------------------------------------------------------------- | ------- | --------- | ------- | --------------------------------------- | ----------------------------------- |
| Feed list, two variants (`published_at` window, read counts per row) | 13,651  | 82.4M     | 846 s   | `src/lib/feed-queries.ts`               | open: runs on edge fills only       |
| Sitemap month counts (full scan, per-row `translations` lookup)      | 625     | 29.5M     | 303 s   | `src/lib/sitemap.ts` `MONTH_COUNTS_SQL` | open                                |
| Day grouped list                                                     | 1,433   | 16.6M     | 123 s   | `src/lib/calendar-queries.ts`           | open                                |
| Category counts                                                      | 28,440  | 16.1M     | 26 s    | `src/lib/feed-queries.ts:466`           | open                                |
| Ingest rescore read (merged members)                                 | 490     | 13.7M     | 215 s   | `worker/ranking.ts`                     | ingest                              |
| Item sources for a list                                              | 6,241   | 12.5M     | 99 s    | feed                                    | open                                |
| Sitemap shard rows                                                   | 1,410   | 12.5M     | 85 s    | `src/lib/sitemap.ts`                    | open                                |
| `learned_keywords` read (326 rows a call)                            | 23,693  | 7.7M      | 12 s    | `worker/topic-learning.ts`              | ingest, called about 70 times a run |
| Story by short id                                                    | 221,485 | 7.8M      | 170 s   | story page, API, OG                     | by design                           |
| Day list with `ROW_NUMBER` per day                                   | 1,486   | 5.8M      | 9 s     | `src/lib/calendar-queries.ts`           | open                                |
| Backfill read (published rows with no media manifest)                | 433     | 5.0M      | 12 s    | ingest backfill                         | ingest                              |
| Days sitemap (`MAX(updated)` by day)                                 | 204     | 4.9M      | 128 s   | `src/lib/sitemap.ts` `DAY_ROWS_SQL`     | open                                |
| Run history list, `workflow_runs`                                    | 122     | 1.0M      | 64 s    | admin                                   | open                                |
| Previous source health, `stats LIKE`                                 | 138     | 1.0M      | 85 s    | ingest `source-health`                  | ingest                              |
| Image coverage read                                                  | 236     | 2.7M      | 70 s    | `worker/image-coverage.ts`              | ingest                              |

The rest of the top 15 by rows read is in the last six rows. Reader queries are about 90% of rows read. Ingest is about 10% (rescore, backfill, topic learning). None of these is worth an index or a rewrite for cost: the largest, the feed list, would save $0 of rows read.

### D1 writes, 1 day (the cost driver that grows)

Rows written a day: 31K on 12-11, 74K on 12-12, 61K on 12-13. Write queries rose from about 3.7K to 16-18K a day. Some of the 12-13 and 12-14 writes are launch-day inserts (the paper catalog and the model release table were rebuilt and backfilled), which no guard removes. An ingest run writes about 960 rows and reads about 96K (46K and 46M a day over 48 runs, inferred; the run stats carry no D1 counts). Insights for the last day (`--sort-by writes`), all ingest:

| Statement                           | Statements | Rows written | Note                                                                                                                                                                  |
| ----------------------------------- | ---------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INSERT INTO papers` upsert         | 10,507     | 11,016       | guarded by a WHERE. 767 papers changed in 24 h and 621 are new, so a row is rewritten about every hour while it trends. By design, close to trend ranking: left alone |
| `INSERT INTO story_related` upsert  | 3,471      | 10,413       | no change guard. Only 1,178 rows are new in 24 h, so about two of three statements rewrite an existing row (about 3 rows with its indexes)                            |
| `UPDATE items SET rank_score`       | 34         | 8,940        | ranking: left alone                                                                                                                                                   |
| `INSERT INTO model_releases` upsert | 1,251      | 4,969        | no change guard, `updated_at` is written every run. The column is read nowhere                                                                                        |
| `INSERT INTO llm_calls`             | 789        | 3,156        | the call log, 4 rows a call with its indexes                                                                                                                          |
| `INSERT INTO sources` seed          | 50         | 3,050        | no change guard: all 61 rows rewritten every run                                                                                                                      |
| `DELETE FROM story_related` prune   | 3,040      | 2,979        |                                                                                                                                                                       |

### Changes in this branch

Committed on `perf/cf-cost`, **not deployed**. No migration, no new index, no change to ranking, prompts or a model chain. D1 writes are the one billed driver that is growing, and they are all ingest. Before is measured (D1 insights). After is inferred from it and is **not measured**.

| Change                                                                                                                                                                                                                                                           | Before (measured)                                                                                                                                                                                                            | After (expected)                                                                              | Proof                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sources` seed (`worker/sources/catalog.ts`): the upsert has a WHERE on name, type and config                                                                                                                                                                    | 1,037 rows in 6 hours from 17 cold isolates: 61 rows each. 3,050 a day                                                                                                                                                       | 0, until the catalog changes                                                                  | `source-seed.migrations.test.ts`: a second seed reports `meta.changes` 0, and a drifted row reports 1                                                                                         |
| `story_related` (`worker/related/step.ts`, `planRelatedWrites`): read the touched stories' stored rows, keep the best 8 over stored and new, write only a new or changed row that makes the 8, delete only a row that falls out. The SQL prune statement is gone | last 6 hours: 1,829 upserts (5,487 rows) and 1,436 rows deleted, 6.9K in all. Only 655 rows were new, so 64% of the upserts were rewrites or were pruned at once. The 1-day window shows the same ratio (1,178 new of 3,471) | about 655 new rows (3 rows each with indexes) and at most 655 deletes: about 2.6K per 6 hours | `related-plan.test.ts` (8 cases: replay, changed score, a match below the 8, a better match, the tie order of the old SQL, a story over the limit) and the existing `related-step.d1.test.ts` |

Together about 7.9K rows written per 6 hours become about 2.6K, a saving of about 5K per 6 hours, or about 20K a day at that rate (inferred, and the rate is rising). That is about 0.6M rows a month, about $0.60 at the $1 per million margin. It is the largest saving measured in this pass, and it is small.

**Reverted: the `model_releases` upsert guard.** The 1-day insights showed 4,969 rows written, but 1,370 of the table's 1,388 rows were first seen in those 24 hours: the table was rebuilt and backfilled, so those were new rows, which a guard cannot remove. In steady state only 19 rows ever had `updated_at` moved past `first_seen_at`, 14 of them in the last 6 hours, and the upsert is not among the top writers of the last 6 hours. The guard saves about 56 rows a day, so it was reverted (`git revert`, commit after `d5de7b6f`). It is not worth a 15-column WHERE.

### Left alone, with the number that says so

| Candidate                                                                                      | Number                                                                                                     | Why not                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cache.cross_version_cache = true`                                                             | page cache MISS 696 an hour in deploy hours, 670 otherwise                                                 | deploys are not what makes pages miss. Owner decision, unchanged                                                                                                      |
| Indexes and query rewrites for the feed list, sitemap, calendar, category counts               | rows read cost $0 (25B included, account at 10.7B)                                                         | an index also adds a row written to every write of the table. Latency only, on cache fills, and the feed list already fills once per edition change                   |
| `learned_keywords` and `topic_daily` read per item (about 70 queries a run, 11.8M rows a week) | $0, 20 s of D1 time a week                                                                                 | nothing to save                                                                                                                                                       |
| `papers` upsert: the largest writer now, 3,961 rows in 6 hours (about 16K a day)               | 767 papers changed in 24 hours, so a row is rewritten about 14 times a day while its upvotes or trend move | by design, close to trend ranking. **Next candidate**: write an upvote rise at most once an hour. That changes how fresh the paper counts are, so it is an owner call |
| `UPDATE items SET rank_score`                                                                  | 8.9K rows a day                                                                                            | ranking                                                                                                                                                               |
| `llm_calls` insert                                                                             | 3.2K rows a day                                                                                            | it is the call log, 4 rows a call with indexes                                                                                                                        |
| Story pages (41.5% of CPU)                                                                     | p50 9 ms, 20% over 40 ms                                                                                   | the static-pages lane owns them                                                                                                                                       |
| OG renders (12.8% of CPU)                                                                      | one render per new story, then R2                                                                          | pre-rendering in CI is the lane's job                                                                                                                                 |
| `/sign-in` for crawlers (3.3% of CPU)                                                          | $0.06 a month                                                                                              | too small                                                                                                                                                             |

### Measure after the deploy

1. `wrangler d1 insights DB --time-period 6h --sort-by writes --limit 12`: `INSERT INTO sources` and `INSERT INTO story_related` rows written against 1,037 and 5,487, and `DELETE FROM story_related` against 1,436.
2. `d1AnalyticsAdaptiveGroups` `rowsWritten` a day over the 3 days after, against 46K (12-07 to 12-14 average) and 61K to 74K on 12-12 and 12-13.
3. The story detail API's `related` for a story that gained a follow-up: still the best 4, same order. The `story_related` row count per story stays at most 8.
4. `bench:cf --usage` cache hit share and CPU a day, only to check nothing moved. This branch changes no cache code.
