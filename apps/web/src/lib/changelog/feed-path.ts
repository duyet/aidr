import { absoluteSiteUrl } from "../locale-url";

/** Kept apart from ./feed.ts so the Worker entry can route the feed, and the
 * /changelog head can link it, without loading the changelog entries. */
export const CHANGELOG_FEED_PATH = "/changelog.xml";
export const CHANGELOG_FEED_URL = absoluteSiteUrl(CHANGELOG_FEED_PATH, "en");
export const CHANGELOG_FEED_CONTENT_TYPE =
  "application/atom+xml; charset=utf-8";
export const CHANGELOG_FEED_CACHE_CONTROL =
  "public, max-age=900, s-maxage=3600";
