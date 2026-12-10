/** Kept apart from ./feed.ts so the Worker entry can route the feed without
 * loading the changelog entries on every cold start. */
export const CHANGELOG_FEED_PATH = "/changelog.xml";
export const CHANGELOG_FEED_CONTENT_TYPE =
  "application/atom+xml; charset=utf-8";
export const CHANGELOG_FEED_CACHE_CONTROL =
  "public, max-age=900, s-maxage=3600";
