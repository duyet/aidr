import "./preview-shim.js";
import { clientHeaders } from "./client-header.js";
import { dayBefore } from "./format.js";
import { withExtRef } from "./ref.js";
import { normalizeApiBase } from "./settings.js";
import { apiUrl, normalizeLang } from "./site-url.js";

const CACHE_KEY = "newsTabFeedCache";

/**
 * A saved digest younger than this paints without any network call. The
 * pipeline publishes every 30 minutes and the API edge caches for 5, so a
 * newer copy cannot exist sooner. The service worker refreshes the cache on a
 * 30-minute alarm (js/background.js), so most new tabs open with zero fetches.
 */
export const CACHE_FRESH_MS = 5 * 60 * 1000;

function asChrome() {
  return globalThis.chrome;
}

export function publicUrl(apiBase, lang = "vi") {
  return apiUrl(normalizeApiBase(apiBase), "/api/public", lang);
}

export function feedUrl(apiBase, lang = "vi") {
  return apiUrl(normalizeApiBase(apiBase), "/api/feed", lang);
}

export function storyUrl(apiBase, id, lang = "vi") {
  const key = String(id || "").trim();
  return apiUrl(
    normalizeApiBase(apiBase),
    `/api/story/${encodeURIComponent(key)}`,
    lang
  );
}

/** Single published story for the in-tab dialog. Null on 404/network. */
export async function fetchStory(apiBase, id, lang = "vi", fetchImpl = fetch) {
  const key = String(id || "").trim();
  if (!key) return null;
  try {
    const res = await fetchImpl(storyUrl(apiBase, key, lang));
    if (!res.ok) return null;
    const body = await res.json();
    return normalizeStory(body);
  } catch {
    return null;
  }
}

function clipText(value) {
  return typeof value === "string" ? value : "";
}

/** Names the site learned from topic frequency; the highlighter reads them. */
function learnedKeywordsFrom(raw) {
  return Array.isArray(raw?.learnedKeywords)
    ? raw.learnedKeywords.map(clipText).filter(Boolean)
    : [];
}

function normalizeBullet(raw) {
  if (!raw || typeof raw !== "object") {
    return { text: "", item_ids: [], image_url: null };
  }
  const itemIds = Array.isArray(raw.item_ids)
    ? raw.item_ids.filter((id) => typeof id === "string")
    : typeof raw.item_id === "string" && raw.item_id
      ? [raw.item_id]
      : [];
  const image = raw.image_url || raw.imageUrl || null;
  return {
    text: clipText(raw.text),
    item_ids: itemIds,
    image_url: typeof image === "string" ? image : null,
  };
}

function normalizeStory(raw) {
  if (!raw || typeof raw !== "object") return null;
  const url = clipText(raw.url);
  const title = clipText(raw.title);
  if (!url && !title) return null;
  const image = raw.image_url || raw.imageUrl || null;
  const sources = Array.isArray(raw.sources)
    ? raw.sources
        .map((s) => {
          if (!s || typeof s !== "object") return null;
          const href = clipText(s.url);
          const name = clipText(s.name || s.source || s.author);
          if (!href && !name) return null;
          return {
            url: href,
            name: name || href,
            author: s.author ? clipText(s.author) : null,
            kind: s.kind ? clipText(s.kind) : null,
          };
        })
        .filter(Boolean)
    : [];
  return {
    id: clipText(raw.id),
    url,
    permalink: clipText(raw.permalink),
    title,
    title_vi: raw.title_vi ? clipText(raw.title_vi) : null,
    summary: raw.summary ? clipText(raw.summary) : null,
    summary_vi: raw.summary_vi ? clipText(raw.summary_vi) : null,
    category: raw.category ? clipText(raw.category) : null,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((tag) => typeof tag === "string" && tag)
      : [],
    image_url: typeof image === "string" ? image : null,
    published_at: Number(raw.published_at) || 0,
    points: Number(raw.points) || 0,
    comments: Number(raw.comments) || 0,
    rank_score: Number(raw.rank_score) || 0,
    vote_net: typeof raw.vote_net === "number" ? raw.vote_net : 0,
    sources,
  };
}

function utcDateKey(epoch) {
  const sec = epoch > 1e12 ? Math.floor(epoch / 1000) : Math.floor(epoch);
  if (!sec) return "";
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

function categoryCountsFor(items) {
  const counts = {};
  for (const item of items) {
    if (!item.category) continue;
    counts[item.category] = (counts[item.category] || 0) + 1;
  }
  return counts;
}

function normalizeDay(raw) {
  if (!raw || typeof raw !== "object") return null;
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map(normalizeStory)
    .filter(Boolean);
  const date = clipText(raw.date) || utcDateKey(items[0]?.published_at || 0);
  if (!date && items.length === 0) return null;
  const fromFeed =
    raw.categoryCounts && typeof raw.categoryCounts === "object"
      ? Object.fromEntries(
          Object.entries(raw.categoryCounts).map(([k, v]) => [
            clipText(k),
            Number(v) || 0,
          ])
        )
      : null;
  return {
    date,
    items,
    categoryCounts:
      fromFeed && Object.keys(fromFeed).length
        ? fromFeed
        : categoryCountsFor(items),
  };
}

function daysFromStories(stories) {
  const byDate = new Map();
  for (const story of stories) {
    const key = utcDateKey(story.published_at) || "unknown";
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(story);
  }
  return [...byDate.entries()]
    .filter(([date]) => date !== "unknown")
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, items]) => ({
      date,
      items,
      categoryCounts: categoryCountsFor(items),
    }));
}

function categoriesFromStories(stories) {
  const counts = new Map();
  for (const story of stories) {
    if (!story.category) continue;
    counts.set(story.category, (counts.get(story.category) || 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }));
}

function itemIndexFromStories(stories) {
  const items = {};
  for (const story of stories) {
    if (!story.id) continue;
    items[story.id] = {
      tags: story.tags || [],
      category: story.category,
      image_url: story.image_url,
    };
  }
  return items;
}

function itemIndexFromFeed(raw) {
  const items = {};
  const days = Array.isArray(raw?.days) ? raw.days : [];
  for (const day of days) {
    const rows = Array.isArray(day?.items) ? day.items : [];
    for (const row of rows) {
      const story = normalizeStory(row);
      if (!story?.id) continue;
      items[story.id] = {
        tags: story.tags,
        category: story.category,
        image_url: story.image_url,
      };
    }
  }
  return items;
}

export function enrichDigest(digest, feedRaw) {
  if (!feedRaw || typeof feedRaw !== "object") return digest;
  const feedCats = Array.isArray(feedRaw.categories)
    ? feedRaw.categories
        .map((c) => ({
          name: clipText(c.name),
          count: Number(c.count) || 0,
        }))
        .filter((c) => c.name)
    : [];
  const feedTrend = Array.isArray(feedRaw.trending)
    ? feedRaw.trending
        .map((row) => ({
          tag: clipText(row.tag),
          count: Number(row.count) || 0,
        }))
        .filter((row) => row.tag)
    : [];
  const feedDays = Array.isArray(feedRaw.days)
    ? feedRaw.days.map(normalizeDay).filter(Boolean)
    : [];
  const stories = feedDays.length
    ? feedDays.flatMap((day) => day.items)
    : digest.stories;
  return {
    ...digest,
    categories: feedCats.length ? feedCats : digest.categories,
    trending: feedTrend.length ? feedTrend : digest.trending,
    days: feedDays.length ? feedDays : digest.days,
    stories,
    items: { ...digest.items, ...itemIndexFromFeed(feedRaw) },
    totalStories: Number(feedRaw.totalStories) || digest.totalStories,
    lastFetchedAt: Number(feedRaw.lastFetchedAt) || digest.lastFetchedAt,
    hasMore: feedRaw.hasMore !== false,
    learnedKeywords: learnedKeywordsFrom(feedRaw).length
      ? learnedKeywordsFrom(feedRaw)
      : digest.learnedKeywords,
  };
}

export function normalizeDigest(raw) {
  const tldr =
    raw?.tldr && typeof raw.tldr === "object"
      ? {
          date: clipText(raw.tldr.date),
          bullets_en: (raw.tldr.bullets_en || []).map(normalizeBullet),
          bullets_vi: (raw.tldr.bullets_vi || []).map(normalizeBullet),
        }
      : null;

  let days = [];
  let stories = [];
  if (Array.isArray(raw?.days) && raw.days.length) {
    days = raw.days.map(normalizeDay).filter(Boolean);
    stories = days.flatMap((day) => day.items);
  } else if (Array.isArray(raw?.stories)) {
    stories = raw.stories.map(normalizeStory).filter(Boolean);
    days = daysFromStories(stories);
  }

  const categories = Array.isArray(raw?.categories)
    ? raw.categories
        .map((c) => ({
          name: clipText(c.name),
          count: Number(c.count) || 0,
        }))
        .filter((c) => c.name)
    : categoriesFromStories(stories);

  const trending = Array.isArray(raw?.trending)
    ? raw.trending
        .map((row) => ({
          tag: clipText(row.tag),
          count: Number(row.count) || 0,
        }))
        .filter((row) => row.tag)
    : [];

  const digest = {
    tldr,
    stories,
    days,
    categories,
    trending,
    items: itemIndexFromStories(stories),
    totalStories: Number(raw?.totalStories) || stories.length,
    lastFetchedAt: Number(raw?.lastFetchedAt) || 0,
    updatedAt: Number(raw?.updatedAt) || Date.now(),
    // Unknown (the public digest says nothing) counts as "there may be more".
    hasMore: raw?.hasMore !== false,
    learnedKeywords: learnedKeywordsFrom(raw),
  };
  if (raw?.items && typeof raw.items === "object") {
    digest.items = { ...digest.items, ...raw.items };
  }
  return digest;
}

const FETCH_MS = 8000;

function cacheSlot(apiBase, lang = "vi") {
  return `${CACHE_KEY}:${normalizeApiBase(apiBase)}:${normalizeLang(lang)}`;
}

/**
 * `cache: "default"` lets the browser reuse a response inside the API's own
 * Cache-Control max-age, and after that revalidate it with the API's ETag:
 * an unchanged edition comes back as an empty 304. The reload button passes
 * "no-cache", which revalidates at once.
 */
async function readJson(url, cache = "default") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_MS);
  try {
    const response = await fetch(url, {
      credentials: "omit",
      cache,
      headers: clientHeaders(),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`http ${response.status}`);
    const type = response.headers.get("content-type") || "";
    if (!type.includes("json")) throw new Error("not json");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Saved digest plus when it was saved. Null when nothing is cached. */
async function readCacheEntry(apiBase, lang = "vi") {
  try {
    const key = cacheSlot(apiBase, lang);
    const bag = await asChrome().storage.local.get(key);
    const cached = bag?.[key];
    if (cached?.digest) {
      return {
        digest: normalizeDigest(cached.digest),
        savedAt: Number(cached.savedAt) || 0,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function readCachedDigest(apiBase, lang = "vi") {
  return (await readCacheEntry(apiBase, lang))?.digest || null;
}

export function isCacheFresh(entry, now = Date.now()) {
  const age = now - (Number(entry?.savedAt) || 0);
  return age >= 0 && age < CACHE_FRESH_MS;
}

export async function writeCachedDigest(digest, apiBase, lang = "vi") {
  try {
    const base = normalizeApiBase(apiBase);
    await asChrome().storage.local.set({
      [cacheSlot(base, lang)]: {
        digest,
        apiBase: base,
        lang: normalizeLang(lang),
        savedAt: Date.now(),
      },
    });
  } catch {
    // ignore quota
  }
}

/** Stable key so the new tab can skip a no-op live re-paint. */
export function digestPaintKey(digest) {
  if (!digest || typeof digest !== "object") return "";
  const first = digest.stories?.[0]?.id || "";
  const n = Array.isArray(digest.stories) ? digest.stories.length : 0;
  const date = digest.tldr?.date || "";
  return `${Number(digest.updatedAt) || 0}|${Number(digest.lastFetchedAt) || 0}|${date}|${first}|${n}`;
}

function tagged(url, content, lang = "vi") {
  return withExtRef(url, content, lang);
}

export async function fetchDigest(
  apiBase,
  { campaign, lang = "vi", force = false } = {}
) {
  const base = normalizeApiBase(apiBase);
  const content = campaign || "hydrate";
  const locale = normalizeLang(lang);
  const cache = force ? "no-cache" : "default";
  try {
    const data = await readJson(
      tagged(publicUrl(base, locale), content, locale),
      cache
    );
    let digest = normalizeDigest(data);
    try {
      const feed = await readJson(
        tagged(
          apiUrl(base, "/api/feed?days=3", locale),
          `${content}_feed`.slice(0, 64),
          locale
        ),
        cache
      );
      digest = enrichDigest(digest, feed);
    } catch {
      // /api/feed has no CORS for web previews; unpacked MV3 host_permissions
      // still succeed. Public digest is enough for AI;DR + stories.
    }
    digest.lastFetchedAt = Date.now();
    await writeCachedDigest(digest, base, locale);
    return { digest, source: "public", stale: false };
  } catch {
    try {
      const data = await readJson(
        tagged(feedUrl(base, locale), `${content}_feed`, locale),
        cache
      );
      const digest = normalizeDigest(data);
      digest.lastFetchedAt = Date.now();
      await writeCachedDigest(digest, base, locale);
      return { digest, source: "feed", stale: false };
    } catch {
      const cached = await readCachedDigest(base, locale);
      if (cached) return { digest: cached, source: "cache", stale: true };
      throw new Error("unavailable");
    }
  }
}

/** Empty days one press steps over before it gives up and keeps its place. */
const MAX_EMPTY_DAYS = 14;

/**
 * The one day before `before` that has stories (web GridFeed Load more).
 * `cursor` is where the next press starts. Throws when a request fails.
 */
export async function fetchEarlierDay(apiBase, before, lang = "vi") {
  const base = normalizeApiBase(apiBase);
  const locale = normalizeLang(lang);
  let cursor = before;
  for (let step = 0; step < MAX_EMPTY_DAYS; step++) {
    const path = `/api/feed?days=1&before=${encodeURIComponent(cursor)}`;
    const raw = await readJson(
      tagged(apiUrl(base, path, locale), "load_more", locale)
    );
    if (!Array.isArray(raw?.days)) throw new Error("no days");
    const days = raw.days.map(normalizeDay).filter((d) => d?.items.length);
    const hasMore = raw.hasMore !== false;
    if (days.length) return { days, hasMore, cursor: days.at(-1).date };
    if (!hasMore) return { days, hasMore, cursor };
    // A day with no stories: step back, or the cursor never moves.
    cursor = dayBefore(cursor);
  }
  return { days: [], hasMore: true, cursor };
}

/**
 * Stale-while-revalidate. `onCache` runs before any network so a new tab can
 * paint immediately. A cache younger than CACHE_FRESH_MS is the answer; an
 * older one is revalidated in the background.
 */
export async function hydrateDigest(
  apiBase,
  { onCache, onLive, lang = "vi" } = {}
) {
  const base = normalizeApiBase(apiBase);
  const locale = normalizeLang(lang);
  const entry = await readCacheEntry(base, locale);
  const cached = entry?.digest || null;
  if (cached) onCache?.(cached);
  if (cached && isCacheFresh(entry)) {
    return { digest: cached, source: "cache", stale: false };
  }
  const campaign = cached ? "hydrate_live" : "hydrate_miss";
  try {
    const live = await fetchDigest(base, { campaign, lang: locale });
    onLive?.(live);
    return live;
  } catch (error) {
    if (cached) {
      const stale = { digest: cached, source: "cache", stale: true };
      onLive?.(stale);
      return stale;
    }
    throw error;
  }
}

/**
 * Background refresh for the service worker alarm. Skips the network while
 * the saved digest is still fresh. Returns true when it fetched.
 */
export async function prefetchDigest(apiBase, lang = "vi") {
  const base = normalizeApiBase(apiBase);
  const locale = normalizeLang(lang);
  if (isCacheFresh(await readCacheEntry(base, locale))) return false;
  await fetchDigest(base, { campaign: "prefetch", lang: locale });
  return true;
}
