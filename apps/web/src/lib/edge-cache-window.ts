/**
 * Lifetimes shared by the Worker cache (`edge-cache.ts`) and its R2 tier
 * (`global-html-cache.ts`), so a copy expires at the same age in both.
 */

/**
 * A dormant colo must never serve content older than this. Ingest publishes
 * every 30 minutes, so 1h keeps a stale homepage or Telegram "full day" link
 * within about two editions of the live one.
 */
export const EDGE_CACHE_STALE_S = 3600;
/**
 * Cap on the fresh window, whatever `s-maxage` a page declares: a settled day
 * archive says a day, and Worker fresh + stale + CDN lifetime must stay under
 * `ASSET_RETENTION_MS` (html-cache.test.ts) or the HTML outlives its chunks.
 */
export const EDGE_CACHE_FRESH_MAX_S = 3600;
/**
 * Fresh window for a page that marks itself settled with
 * `EDGE_FRESH_HINT_HEADER`: a story old enough that ranks, summary and
 * sources no longer move, or a past day. Worker fresh + stale + the CDN and
 * browser layers of the page's policy must stay under `ASSET_RETENTION_MS`
 * (html-cache.test.ts). Its R2 copy outlives deploys, so 36h lets a crawler's
 * daily revisit of a settled story land on a copy (2 days of logs to
 * 2026-12-10: about 1.8 requests per settled story and language in 48h).
 */
export const EDGE_CACHE_SETTLED_FRESH_S = 129_600;
/**
 * Fresh window for a settled story page, which replaces
 * `EDGE_CACHE_SETTLED_FRESH_S` for story keys only. On 2026-12-11, 60% of
 * story requests rendered (mean 66 ms CPU, 46% of the Worker's CPU) and 79% of
 * those were settled stories, half of them over 30 days old: crawlers come
 * back to an archive story less often than every 36h. A text edit still shows
 * at once, because the R2 tier drops a story copy older than the story's last
 * `item_content_log` row (`global-html-cache.ts`). Changes that write no
 * log row (a backfilled image) show within this window.
 */
export const STORY_SETTLED_FRESH_S = 7 * 86_400;
/** Story age after which ranks stop moving (ALGORITHM.md rank window, 72h). */
export const STORY_SETTLED_AGE_S = 72 * 3600;
/**
 * Set by a route to ask the Worker cache for `EDGE_CACHE_SETTLED_FRESH_S`
 * instead of its `s-maxage`, which `withSsrLocaleResponse` rewrites to 300s
 * and which bare, private-to-clients pages do not carry at all. The Worker cache
 * strips it before the client sees the response.
 */
export const EDGE_FRESH_HINT_HEADER = "x-aidr-edge-fresh";
/**
 * Lifetime of an edition response, at the edge and in the Worker cache, while
 * the content version names it. A purge or a new version ends it at every
 * content change; the lifetime itself only bounds what no version announces,
 * the read-count order and vote totals.
 */
export const EDITION_TTL_S = 900;
/** Cache-key param that carries the content version of an edition page. */
export const CONTENT_VERSION_PARAM = "__c";
/** Bump to orphan every stored page (Worker cache and R2) after a markup-shape change. */
export const EDGE_CACHE_VERSION = "3";
