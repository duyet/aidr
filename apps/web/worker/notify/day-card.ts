import {
  DAY_CARD_CANDIDATES,
  hasDayOgCopy,
  pickDayCardItems,
} from "../../src/lib/day-card-pick.js";
import { readSession } from "../../src/lib/db.js";
import {
  localizedTitle,
  looksVietnamese,
} from "../../src/lib/display-title.js";
import { getDayArchive } from "../../src/lib/feed-queries.js";
import { absoluteSiteUrl } from "../../src/lib/locale-url.js";
import { storyPath } from "../../src/lib/slug.js";
import type { FeedItem, Lang } from "../../src/lib/types.js";
import { firstSentence } from "../sentences.js";
import { stripEmbeddedChrome } from "../translation-terms.js";
import type { Env } from "../types.js";
import { withoutRestatedHeadline } from "./headline-repeat.js";
import type { DailyDigest, DigestBullet } from "./types.js";

export interface DayCard {
  bullets: DigestBullet[];
  itemIds: string[];
  version: string;
  youtubeId: string | null;
}

export function dayCardVersion(ids: readonly string[]): string {
  let hash = 2166136261;
  const text = ids.join("\n");
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(4, "0");
}

const HIGHLIGHT_SUMMARY_CAP = 400;

type HighlightCopy = {
  title: string;
  title_vi: string | null;
  source_lang: Lang;
  summary?: string | null;
  summary_vi?: string | null;
};

function sameLanguageSummary(item: HighlightCopy, lang: Lang): string | null {
  const text = lang === "vi" ? item.summary_vi : item.summary;
  const raw = text ? stripEmbeddedChrome(text.replace(/\s+/g, " ")) : "";
  if (!raw) return null;
  if (/^no summary is available\.?$/i.test(raw)) return null;
  if (lang === "vi" ? !looksVietnamese(raw) : looksVietnamese(raw)) return null;
  return raw;
}

const TRAILING_ATTRIBUTION = /\s*\([^()]*\)\s*$/;

function sentenceExtendingHeadline(
  title: string,
  summary: string
): string | null {
  const head = title.replace(TRAILING_ATTRIBUTION, "").trim().toLowerCase();
  const sentence = firstSentence(summary);
  if (!head || sentence.length > HIGHLIGHT_SUMMARY_CAP) return null;
  if (!sentence.toLowerCase().startsWith(head)) return null;
  const after = sentence.slice(head.length);
  if (/^[\p{L}\p{N}]/u.test(after)) return null;
  const tail = after.replace(/^\s*\([^()]*\)/, "");
  return /[\p{L}\p{N}]/u.test(tail) ? sentence : null;
}

function highlightLine(
  item: HighlightCopy,
  lang: Lang
): Pick<DigestBullet, "text" | "lead"> {
  const title = localizedTitle(item, lang).text.replace(/\s+/g, " ").trim();
  const summary = sameLanguageSummary(item, lang);
  if (!summary) return { text: title };
  const extended = sentenceExtendingHeadline(title, summary);
  if (extended) return { text: extended, lead: title };
  const rest = withoutRestatedHeadline(title, summary);
  const sentence = rest ? firstSentence(rest) : "";
  if (!sentence || sentence.length > HIGHLIGHT_SUMMARY_CAP) {
    return { text: title };
  }
  return { text: `${title} — ${sentence}`, lead: title };
}

export function highlightBulletText(item: HighlightCopy, lang: Lang): string {
  return highlightLine(item, lang).text;
}

function toBullets(items: FeedItem[], lang: Lang): DigestBullet[] {
  return items.map((item) => ({
    ...highlightLine(item, lang),
    url: absoluteSiteUrl(storyPath(item, lang), lang),
    category: item.category,
  }));
}

export async function loadDayCard(
  env: Pick<Env, "DB">,
  date: string,
  lang: Lang
): Promise<DayCard | null> {
  if (!env.DB) return null;
  const archive = await getDayArchive(readSession(env.DB), date);
  const ranked = (archive.day?.items ?? [])
    .filter((item) => hasDayOgCopy(item, lang))
    .slice(0, DAY_CARD_CANDIDATES);
  const lead = pickDayCardItems(ranked);
  if (lead.length === 0) return null;
  const itemIds = lead.map((item) => item.id);
  const video = archive.videos[lang];
  return {
    bullets: toBullets(lead, lang),
    itemIds,
    version: dayCardVersion(itemIds),
    youtubeId: video?.youtube_id ?? video?.short_id ?? null,
  };
}

interface DigestPage {
  digest: DailyDigest;
  version?: string;
  youtubeId?: string | null;
}

export async function digestPage(
  env: Pick<Env, "DB">,
  digest: DailyDigest
): Promise<DigestPage> {
  try {
    const card = await loadDayCard(env, digest.date, digest.lang);
    if (!card) return { digest };
    return {
      digest: { ...digest, bullets: card.bullets },
      version: card.version,
      youtubeId: card.youtubeId,
    };
  } catch (error) {
    console.error(
      `telegram day card stories failed for ${digest.date}: ${error instanceof Error ? error.message : "unknown"}`
    );
    return { digest };
  }
}
