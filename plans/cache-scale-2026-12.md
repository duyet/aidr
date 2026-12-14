# Cache at scale: revalidate only when content changes (2026-12-12)

Status (2026-12-14, ecb98a80): IN FLIGHT. CF cost and caching lane (branch perf/cache-revalidate); not audited in the 2026-12-14 sweep.

Goal: aidr.today (website, public API, iOS app, Chrome extension) serves 1,000,000 daily readers with almost every request answered by Cloudflare's edge cache. The Worker and D1 work only when a pipeline run or an editor changes content, and a reader never sees the previous edition after a change.

Branch `perf/cache-revalidate`. Static pre-rendered pages are a separate lane (`feat/static-pages`, `plans/static-pages-2026-12.md`); this plan does not generate static files and leaves story, day and week pages to it.

Every figure is marked **measured**, **docs** (Cloudflare documentation read 2026-12-12), **inferred** or **guess**.

## Baseline

`bench:cf --samples 7 --usage`, 2026-12-12 07:51 UTC, one client, production (measured).

| Surface               | TTFB p50 | TTFB p95 | Bytes                  | cf-cache-status  | x-aidr-cache   |
| --------------------- | -------- | -------- | ---------------------- | ---------------- | -------------- |
| home `/`              | 81 ms    | 176 ms   | 476 KB                 | BYPASS 7         | STALE 2, HIT 5 |
| home `?lang=en`       | 70 ms    | 94 ms    | 467 KB                 | EXPIRED 1, HIT 6 | STALE 7        |
| story `/{id}`         | 70 ms    | 84 ms    | 68 KB                  | BYPASS 7         | STALE 3, HIT 4 |
| story `?lang=en`      | 59 ms    | 68 ms    | 68 KB                  | EXPIRED 1, HIT 6 | HIT 7          |
| `/api/feed?lang=en`   | 55 ms    | 64 ms    | 511 KB (146 KB brotli) | HIT 7            | none           |
| `/api/public?lang=en` | 50 ms    | 259 ms   | 28 KB (8 KB brotli)    | EXPIRED 1, HIT 6 | none           |
| OG image              | 51 ms    | 142 ms   | 55 KB                  | HIT 7            | none           |
| thumbnail             | 53 ms    | 74 ms    | 5 KB                   | HIT 7            | none           |

Usage, 7-day average (measured): 205,788 requests a day, 66,299 Worker invocations (32%), 3.10 M CPU-ms, 45.1 M D1 rows read, 35,066 rows written, cache hit share 0.64, $6.12 per 30 days at list price.

### What the numbers do and do not say

- The p50s are the warm path. Each surface is sampled 7 times in a row, so 6 of 7 samples hit the copy the first one stored. One cold request per route from this host at 07:52 UTC (measured): `/api/feed` 1.07 to 1.21 s, `/api/public` 1.05 s, `/sitemap.xml` 1.05 s, `/api/system` 1.79 s, home 0.21 to 0.23 s. 15 of 18 routes were a MISS.
- Hit share 0.64 is the share of all billed requests that Workers Cache answered. Four things hold it down:
  1. **Short edge lifetimes that block.** Every public route sends `s-maxage` with `stale-while-revalidate`. With `s-maxage` present Workers Cache ignores `stale-while-revalidate` and blocks on the Worker at expiry (docs). The feed expires every 120 s, the homepage every 300 s. That is the EXPIRED column.
  2. **Deploys.** The Worker version is part of the cache key, so each deploy starts cold (docs). There were 5, 20, 5 and 12 successful deploys on 12-09 to 12-12 (measured).
  3. **Bare URLs.** `/` and `/{id}` without `?lang=` pick the language from a cookie, so they are `private, no-store` and bypass the edge by design. The Worker cache answers them in about 2 ms of CPU on a hit and about 200 ms when its 300 s copy is stale (cost report, measured).
  4. **Crawlers on the long tail.** 1,781 distinct stories in 2,307 sampled requests (cost report, measured). Not reader traffic, and not in this plan.
- **The feed's ETag changed on every render.** The body carries `updatedAt: Date.now()`, and the ETag was a hash of the body. Two URLs of the same feed, fetched seconds apart, had different tags (measured: `13cc61c1…` and `020c1a6f…`). So a client's `If-None-Match` matched only until the edge stored a new render, every 120 s. The homepage polls the 3-day feed every 120 s, so an open tab downloaded about 146 KB most times (inferred).
- A conditional request on a cold edge key is safe: Cloudflare strips `If-None-Match`, stores the 200 and answers the client 304 itself (measured on `/api/story` with a unique query: 304 and MISS, then HIT).
- The iOS app already keeps bodies on disk and sends `If-None-Match` (`ContentClient.swift`). The extension uses the browser's HTTP cache, which does the same. Neither needs a change.

## What Cloudflare offers (docs)

- Workers Cache is the Worker's own cache in front of it. A hit does not run the Worker and costs no CPU, but it is a billed request. Static asset requests are billed too once the cache is on.
- `ctx.cache.purge({ tags })` or `cache.purge` from `cloudflare:workers` deletes by `Cache-Tag`, by path prefix or everything, with Instant Purge. No API token or dashboard access is needed, on any plan. It is scoped to the entrypoint that calls it, and rate limited at the Free tier.
- `Cloudflare-CDN-Cache-Control` sets the edge lifetime apart from the browser's and is stripped before the response leaves. `Cache-Tag` is stripped too.
- Local tests cannot exercise Workers Cache. A purge can only be proven on the deployed site.

## Design

One row in D1, `content_version` (migration 0097): `version`, `changed_at`, `purged_version`.

1. **A content change is announced.** The ingest run does it after it writes new stories, again before email, Telegram and push send readers to the site, and once more after the run closes. Editors do it from `items.update` and `unmerge`. The announcement bumps the version, purges the `edition` tag and records that the purge for that version worked.
2. **It runs in the default entrypoint.** A Workflow is another entrypoint, so its purge would not reach the public responses. The run posts to `/api/admin/content/changed` over the Worker's own `exports.default` with the admin token.
3. **The edge keeps edition routes for 900 s, or until the purge.** The Worker adds `Cache-Tag: edition` and `Cloudflare-CDN-Cache-Control: max-age=900, stale-while-revalidate=300`. The 900 s only bounds what no version announces: the read-count order and vote totals. Browsers keep today's `max-age`.
4. **The long lifetime needs proof.** The Worker sends it only while `purged_version` equals `version`. If a purge fails, or the loopback is not available, the edge keeps today's short `s-maxage`. A broken purge degrades to today's behaviour, not to a stale site.
5. **The Worker cache keys edition pages by the version.** Without this a purged edge would refill from the Worker cache's old copy. `/` and the RSS feeds carry `__c=<version>` in their key and stay fresh for 900 s instead of 300. A response a shared cache may store reads the row from the D1 primary; a bare page reuses a read for 30 s.
6. **The R2 tier keeps one object per page.** The version stays out of the object name and is checked from metadata, so objects do not pile up per version.
7. **The last purge of a run carries no new version.** A render that began before a bump can be stored after its purge. The purge at the next checkpoint, minutes later, removes it.
8. **The ETag skips the render time.** Two renders of one edition share a tag, so a 304 survives a new edge copy, a deploy and a colo change.
9. **The homepage polls only while visible.**

Not done, with reasons:

- **ETag from the content version.** The feed also carries read-count order and votes, which change without a version. A body hash stays true. The edge answers 304 on a hit without the Worker (measured).
- **KV or R2 snapshot of the edition.** With the edge holding the feed until a change, D1 is read once per key per cache tier per change. A snapshot would save that one query and add a second copy to keep right.
- **Paging the feed.** `days=1` already exists and the homepage's first paint uses it. The app's `days=3` body is 146 KB compressed and now comes back as a 304 unless the edition changed. Per-item `sources` is 28% of the body (measured, 132 KB of 475 KB); trimming it changes the API shape for the app and the extension and is left as a follow-up.
- **Story, day and week pages.** They keep today's policy. The static-pages lane replaces them.

## Per route

| Route                                                                                             | Before                                                                              | After                                                                                                          |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `/?lang=xx`                                                                                       | edge 300 s, blocking at expiry; Worker cache 300 s then a stale serve plus a render | edge 900 s with background refresh, purged at each change; Worker cache keyed by version, 900 s                |
| `/` bare                                                                                          | edge BYPASS; Worker cache 300 s, then about 200 ms CPU per stale hit                | edge BYPASS (language comes from a cookie); Worker cache keyed by version, 900 s; at most 30 s behind a change |
| `/api/feed?lang=`, `/feed.json?lang=`                                                             | edge 120 s, blocking; ETag new on every render                                      | edge 900 s, purged; stable ETag                                                                                |
| `/api/public?lang=`                                                                               | edge 300 s, blocking; ETag new on every render                                      | edge 900 s, purged; stable ETag                                                                                |
| `/api/feed/freshness`                                                                             | edge 120 s                                                                          | edge 900 s, purged; also returns the content version                                                           |
| `/feed.xml`, `/rss.xml` with `?lang=`                                                             | edge 600 s; Worker cache 600 s                                                      | edge 900 s, purged; Worker cache keyed by version                                                              |
| bare `/api/feed`, bare `/feed.xml`                                                                | private, per reader                                                                 | unchanged (the RSS Worker-cache copy is keyed by version)                                                      |
| `/{id}`, `/date/…`, `/week/…`                                                                     | edge 300 s; Worker cache 600 s or 36 h settled; R2                                  | unchanged, static-pages lane                                                                                   |
| `/api/story`, `/api/week`, `/api/calendar`, `/api/models`, `/api/papers`, sitemaps, `/api/system` | edge 300 to 900 s, blocking at expiry                                               | unchanged; next candidates for the tag                                                                         |
| thumbnails, OG images, `/assets/*`                                                                | edge 7 days to 1 year                                                               | unchanged                                                                                                      |

Staleness after a publish. Before: up to the edge lifetime (120 to 600 s) plus the Worker cache's (300 to 600 s, then one stale serve). After: none at the edge once the purge lands, at most 30 s on bare `/`. A browser's own copy (60 to 300 s) is unchanged; no purge reaches it.

## Measured gains

Local, by test (measured):

- A homepage copy stays a hit for 899 s while the version holds; the unversioned key goes stale at 301 s and renders (`edge-cache.test.ts`). Renders per colo and language drop from one per 300 s of traffic (up to 288 a day) to one per version or 900 s (at most about 192 a day), and a colo that finds the R2 copy does not render.
- A new version is a miss on the next request (`edge-cache.test.ts`, `global-html-cache.test.ts`).
- Two renders of one edition share an ETag and the second is a 304 (`etag.test.ts`).
- A hidden tab asks for nothing (`visible-poll.test.ts`).

Production: not measured. Nothing is deployed, and Workers Cache does not run locally. After the deploy `bench:cf` prints the feed's edge age against the last content change and whether the purge is on record, and `--enforce` fails when the edge copy predates the change. Expected, not measured: Worker runs for the feed fall from one per 120 s per key and tier (720 a day) to at most 192; the EXPIRED column goes away for edition routes.

## Load model: 1,000,000 daily readers

Per web visit (guess, to be replaced by GA4 and zone analytics): 2 HTML pages, 10 asset requests (half the visits have them in the browser cache), 15 thumbnails, 3 API reads, 3 beacons (`/api/read`, `/api/e`). About 33 requests. At 1.5 visits a reader: 50 M requests a day.

|                              | Today (measured) | 1 M readers (model)                                                               |
| ---------------------------- | ---------------- | --------------------------------------------------------------------------------- |
| Requests a day               | 205,788          | about 50 M                                                                        |
| Answered at the edge         | 64%              | about 88%                                                                         |
| Worker invocations a day     | 66,299           | about 6.1 M: 1.5 M bare pages, 4.5 M beacons, 0.1 M cache fills and crawlers      |
| CPU-ms a day                 | 3.10 M           | about 30 M: bare pages 2 ms each, beacons about 5 ms, fills and renders about 5 M |
| D1 rows read a day           | 45.1 M           | about 125 M, from about 31 K feed fills (8 keys, about 20 upper tiers, 192 a day) |
| D1 rows written a day        | 35,066           | about 1.5 M, one per story open                                                   |
| Cost per 30 days, list price | $6.12            | about $510: requests $450, D1 writes $45, CPU $18                                 |

What the model says:

- **Caching is not the limit at 1 M. The request count is.** A cache hit is still a billed request ($0.30 per million), so 88% edge hits cost the same in requests as 0%. CPU and D1 reads are 4% of the bill.
- Three things would cut it, each an owner decision outside this branch:
  1. **Thumbnails and OG images from the R2 domain** (`og.aidr.today` already serves the stored ones). 15 of the 33 requests leave the Worker's bill: about $200 a month at 1 M.
  2. **Static assets off the cache-enabled Worker.** Asset requests are free on a Worker without the cache (docs). About $135 a month at 1 M. The static-pages lane decides where assets live.
  3. **Beacons.** Sample or batch `/api/read` and `/api/e`: 4.5 M invocations and 1.5 M D1 writes a day.
- The 30 s bound on bare `/` costs one D1 primary read per isolate per 30 s, not one per request.
- The numbers scale with visits, not with content: a 2 M day doubles requests and beacons and adds no renders.

## Risks

| Risk                                                                          | What happens                              | Guard                                                                             |
| ----------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------- |
| The purge is rejected or rate limited                                         | The edge keeps the short lifetime         | `purged_version` is not advanced; the run logs a warning                          |
| `exports.default` is not available inside the Workflow (not provable locally) | No purge is recorded                      | Same fallback; the version still moves, so the Worker cache drops the old edition |
| A purge reports success but does not reach the responses                      | The feed is up to 900 s behind a change   | `bench:cf --enforce` fails on an edge copy older than the change; roll back       |
| A render stored after its purge                                               | One key holds the previous edition        | The next checkpoint's purge removes it, at the latest the one after `close-run`   |
| D1 primary read on each edge fill of `/?lang=` and RSS                        | Tens of ms on a miss                      | Only on a miss; bare pages reuse a read for 30 s                                  |
| Two bumps per run                                                             | Up to 96 versions a day                   | Each costs one render per page per colo without an R2 copy                        |
| Migration number 0097 taken by another branch                                 | `check:migration-order` refuses the merge | Renumber here and in `docs/decisions/migration-rollback.md`                       |

## Rollback

- Fast, no deploy: `UPDATE content_version SET purged_version = 0 WHERE id = 1;` holds until the next successful purge. To hold it, `DROP TABLE content_version;`: the Worker reads no state, sends no long lifetime and uses unversioned keys, which is today's behaviour.
- Full: revert the branch and deploy. A deploy starts every edge key cold, so no long-lived copy survives it.
- The stable ETag and the visible-only poll have no state and revert with the code.

## Units

1. `perf(web)`: ETag without the render time.
2. `perf(web)`: content version, edition tag, purge on change, versioned Worker cache.
3. `perf(web)`: homepage poll only while visible; extension comment.
4. `perf(web)`: `bench:cf` edition check; `/api/feed/freshness` returns the content version.

iOS: no change. The app already revalidates with its ETag, and the stable ETag is what makes that pay.

## After the deploy

1. `pnpm --filter @aidr/web run bench:cf -- --usage`: the last line must say `purge on record: yes` and name no edition breach.
2. Wait for one ingest run, then `curl -sI 'https://aidr.today/api/feed?lang=en'`: `age` must be smaller than the seconds since the run's `edge-purge-content` step.
3. Compare `cacheHitShare` and `cpuMsPerDay` over the next 7 days with the baseline above.

## Owner decisions

1. Thumbnails and OG images from the R2 domain, and where static assets live (request cost at scale).
2. `cache.cross_version_cache = true` in `wrangler.toml`: the edge would keep its copies across the 5 to 20 deploys a day. It needs a purge at deploy for HTML that names new chunks, so it belongs after this branch proves the purge.
3. Zone Analytics Read on the API token, so the model's per-visit guess can be replaced by measured paths.
4. Sampling or batching the read and event beacons.
