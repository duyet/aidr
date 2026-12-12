import {
  articleId,
  evidenceTokens,
  isTitleNearDuplicate,
  normalizeTitleForDedupe,
  significantTitleTokens,
} from "../dedupe.js";
import { MERGE_LOOKBACK_SEC } from "../ingest/context.js";
import { canonicalizeMediaUrl } from "../media.js";

export interface StoryRef {
  id: string;
  source_id: string;
  url: string;
  title: string;
  published_at: number;
  source_lang: string | null;
  title_en: string | null;
}

export interface LiveRef extends StoryRef {
  root: string;
}

export type TwinRule = "url" | "aggregator-slug" | "article-id" | "exact-title";

const AGGREGATOR_SLUG =
  /^https?:\/\/(?:www\.)?(?:huggingnews\.com|marketbrief\.now)\/.*-([0-9a-f]{8})\/?$/i;

export function aggregatorSlugHash(url: string): string | null {
  return AGGREGATOR_SLUG.exec(url)?.[1]?.toLowerCase() ?? null;
}

export function storyUrlKey(url: string): string {
  const canonical = canonicalizeMediaUrl(url);
  if (!canonical) return url;
  const parsed = new URL(canonical);
  const host = parsed.hostname.replace(/^www\./, "");
  return `${host}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
}

const isVietnamese = (ref: StoryRef) => ref.source_lang === "vi";

interface TitleKey {
  raw: string;
  normalized: string;
  tokens: Set<string>;
  evidence: Set<string>;
}

function titleKey(raw: string): TitleKey {
  return {
    raw,
    normalized: normalizeTitleForDedupe(raw),
    tokens: significantTitleTokens(raw),
    evidence: evidenceTokens(raw),
  };
}

interface StoryKeys {
  url: string;
  slug: string | null;
  article: string | null;
  title: TitleKey;
  english: TitleKey | null;
}

const keyCache = new WeakMap<StoryRef, StoryKeys>();

function keysOf(ref: StoryRef): StoryKeys {
  let keys = keyCache.get(ref);
  if (!keys) {
    const title = titleKey(ref.title);
    const english = ref.title_en?.trim();
    keys = {
      url: storyUrlKey(ref.url),
      slug: aggregatorSlugHash(ref.url),
      article: articleId(ref.url),
      title,
      english: !isVietnamese(ref) ? title : english ? titleKey(english) : null,
    };
    keyCache.set(ref, keys);
  }
  return keys;
}

const withinLookback = (
  a: StoryRef,
  b: StoryRef,
  windowSec = MERGE_LOOKBACK_SEC
) => Math.abs(a.published_at - b.published_at) <= windowSec;

export const TWIN_WINDOW_SEC = MERGE_LOOKBACK_SEC + 24 * 60 * 60;

export function sameStoryRule(a: StoryRef, b: StoryRef): TwinRule | null {
  const ka = keysOf(a);
  const kb = keysOf(b);
  if (ka.url === kb.url) return "url";
  if (ka.slug !== null && ka.slug === kb.slug) return "aggregator-slug";
  if (ka.article !== null && ka.article === kb.article) return "article-id";
  if (
    ka.title.normalized !== "" &&
    ka.title.normalized === kb.title.normalized &&
    a.source_id !== b.source_id &&
    withinLookback(a, b)
  ) {
    return "exact-title";
  }
  return null;
}

function comparedTitles(a: StoryRef, b: StoryRef): [TitleKey, TitleKey] | null {
  const ka = keysOf(a);
  const kb = keysOf(b);
  const pair =
    isVietnamese(a) === isVietnamese(b)
      ? [ka.title, kb.title]
      : [ka.english, kb.english];
  return pair[0] && pair[1] ? [pair[0], pair[1]] : null;
}

export function isLikelySameEvent(
  a: StoryRef,
  b: StoryRef,
  windowSec = MERGE_LOOKBACK_SEC
): boolean {
  if (!withinLookback(a, b, windowSec)) return false;
  const titles = comparedTitles(a, b);
  if (!titles) return false;
  const [ta, tb] = titles;
  if (ta.normalized !== "" && ta.normalized === tb.normalized) return true;
  let shared = 0;
  for (const token of ta.tokens) if (tb.tokens.has(token)) shared++;
  return shared >= 2 && isTitleNearDuplicate(ta.raw, tb.raw);
}

const SHARED_EVIDENCE_MIN = 4;

function sharesHeadlineEvidence(a: StoryRef, b: StoryRef): boolean {
  if (!withinLookback(a, b, TWIN_WINDOW_SEC)) return false;
  const titles = comparedTitles(a, b);
  if (!titles) return false;
  let shared = 0;
  for (const token of titles[0].evidence) {
    if (titles[1].evidence.has(token)) shared++;
  }
  return shared >= SHARED_EVIDENCE_MIN;
}

export interface TwinMatch<T extends StoryRef = StoryRef> {
  ref: T;
  rule: TwinRule | null;
}

export function twinMatches<T extends StoryRef>(
  rows: readonly StoryRef[],
  candidates: readonly T[]
): TwinMatch<T>[] {
  const own = new Set(rows.map((row) => row.id));
  const out: TwinMatch<T>[] = [];
  for (const ref of candidates) {
    if (own.has(ref.id)) continue;
    const rule =
      rows.map((row) => sameStoryRule(row, ref)).find((r) => r !== null) ??
      null;
    if (
      rule !== null ||
      rows.some(
        (row) =>
          isLikelySameEvent(row, ref, TWIN_WINDOW_SEC) ||
          sharesHeadlineEvidence(row, ref)
      )
    ) {
      out.push({ ref, rule });
    }
  }
  return out;
}
