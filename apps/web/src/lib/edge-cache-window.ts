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
 * sources no longer move. Worker fresh + stale + the CDN and browser layers of
 * the 300s policy must stay under `ASSET_RETENTION_MS` (html-cache.test.ts).
 */
export const EDGE_CACHE_SETTLED_FRESH_S = 28_800;
/** Story age after which ranks stop moving (ALGORITHM.md rank window, 72h). */
export const STORY_SETTLED_AGE_S = 72 * 3600;
/**
 * Set by a route to ask the Worker cache for `EDGE_CACHE_SETTLED_FRESH_S`
 * instead of its `s-maxage`, which `withSsrLocaleResponse` rewrites to 300s
 * and which bare, private-to-clients pages do not carry at all. The Worker cache
 * strips it before the client sees the response.
 */
export const EDGE_FRESH_HINT_HEADER = "x-aidr-edge-fresh";
