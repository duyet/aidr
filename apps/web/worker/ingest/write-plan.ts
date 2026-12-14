import { MAX_SOURCES_PER_ITEM } from "../d1-bind.js";
import {
  type CanonicalUpdate,
  type MergePlanEntry,
  unionSources,
} from "../dedupe.js";
import {
  buildMediaManifest,
  type MediaManifest,
  parseMediaManifest,
  primaryThumbnailUrl,
} from "../media.js";
import { rankScore, rankSignals, storyCategory } from "../ranking.js";
import type { FetchedItem } from "../sources/types.js";
import { ruleKind } from "../tag-facets.js";
import { MAX_MERGED_TOPICS, unionTopics } from "../topics.js";
import { RELEVANCE_THRESHOLD } from "./context.js";
import type { ItemScore } from "./score.js";
import type { ItemTranslation } from "./translate.js";

type ItemStatus = "merged" | "rejected" | "published";

export function itemStatus(
  mergeEntry: MergePlanEntry | undefined,
  relevance: number
): ItemStatus {
  if (mergeEntry) return "merged";
  return relevance < RELEVANCE_THRESHOLD ? "rejected" : "published";
}

export function persistedViTranslation(
  status: ItemStatus,
  item: Pick<FetchedItem, "title" | "summary" | "sourceLang">,
  translation: Pick<ItemTranslation, "title" | "summary"> | undefined
): { title: string; summary: string } | null {
  if (status !== "published") return null;
  if (translation?.title) {
    return { title: translation.title, summary: translation.summary ?? "" };
  }
  if (item.sourceLang === "vi") {
    return { title: item.title.trim(), summary: item.summary?.trim() ?? "" };
  }
  return null;
}

interface NewItemWrite {
  item: FetchedItem;
  score: (ItemScore & { tags: string[] }) | undefined;
  status: ItemStatus;
  rank: number;
  llmTokens: number;
  translation: { title: string; summary: string } | null;
  writeSources: boolean;
}

export function planNewItemWrite(input: {
  sourceId: string;
  item: FetchedItem;
  score: ItemScore | undefined;
  translation: ItemTranslation | undefined;
  mergeEntry: MergePlanEntry | undefined;
  canonicalUpdate: CanonicalUpdate | undefined;
  canonicalTags: string[] | undefined;
  now: number;
  voteNet?: number;
}): NewItemWrite {
  const {
    sourceId,
    item,
    score,
    translation,
    mergeEntry,
    canonicalUpdate,
    now,
    voteNet = 0,
  } = input;
  const absorbs = canonicalUpdate && !canonicalUpdate.isExisting;

  const currentThumbnail = primaryThumbnailUrl(
    item.mediaManifest,
    item.imageUrl,
    item.url
  );
  const extraMedia = absorbs ? (canonicalUpdate.extraMedia ?? []) : [];
  const extraLegacyImages =
    absorbs && !currentThumbnail
      ? (canonicalUpdate.extraImageUrls ?? []).map((url) => ({
          type: "image" as const,
          url,
        }))
      : [];
  const combinedMedia = buildMediaManifest(
    [
      ...(item.mediaManifest?.assets ?? []),
      ...extraMedia,
      ...extraLegacyImages,
    ],
    { articleUrls: [item.url] }
  );
  const effectiveItem: FetchedItem = {
    ...item,
    mediaManifest: combinedMedia,
    imageUrl:
      primaryThumbnailUrl(combinedMedia, item.imageUrl, item.url) ?? undefined,
    ...(absorbs
      ? {
          points: canonicalUpdate.maxPoints,
          comments: canonicalUpdate.maxComments,
          sources: unionSources(
            item.sources ?? [],
            canonicalUpdate.extraSources,
            MAX_SOURCES_PER_ITEM,
            item.url
          ),
        }
      : {}),
  };

  const canonicalTopics = absorbs
    ? unionTopics(
        input.canonicalTags ?? [],
        canonicalUpdate.extraTopics,
        MAX_MERGED_TOPICS
      )
    : (input.canonicalTags ?? []);

  const status = itemStatus(mergeEntry, score?.relevance ?? 0.5);
  const rank = rankScore({
    importance: score?.importance ?? 5,
    quality: score?.quality ?? 5,
    publishedAt: effectiveItem.publishedAt * 1000,
    now,
    ...rankSignals([
      {
        sourceId,
        points: effectiveItem.points ?? 0,
        comments: effectiveItem.comments ?? 0,
        url: effectiveItem.url,
      },
      ...(absorbs ? (canonicalUpdate.members ?? []) : []),
    ]),
    voteNet,
    category: storyCategory(score?.category),
    kind: ruleKind({
      title: item.title,
      sourceId,
      category: score?.category ?? null,
    }),
  });

  return {
    item: effectiveItem,
    score: score ? { ...score, tags: canonicalTopics } : undefined,
    status,
    rank,
    llmTokens: (score?.tokens ?? 0) + (translation?.tokens ?? 0),
    translation: persistedViTranslation(status, item, translation),
    writeSources:
      !mergeEntry &&
      effectiveItem.sources !== undefined &&
      effectiveItem.sources.length > 0,
  };
}

export function parseTagsJson(tags: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(tags ?? "[]");
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
}

export interface ExistingCanonicalRow {
  tags: string | null;
  url: string;
  image_url: string | null;
  media_manifest: string | null;
}

export function planExistingCanonicalMedia(
  existing: ExistingCanonicalRow | null | undefined,
  update: CanonicalUpdate
): { topics: string[]; manifest: MediaManifest; imageUrl: string | null } {
  const topics = unionTopics(
    parseTagsJson(existing?.tags),
    update.extraTopics,
    MAX_MERGED_TOPICS
  );

  const articleUrls = [existing?.url];
  const existingManifest = parseMediaManifest(
    existing?.media_manifest,
    existing?.image_url,
    existing?.url
  );
  const incomingMedia = buildMediaManifest(update.extraMedia ?? [], {
    articleUrls,
  });
  const hasIncomingThumbnail = Boolean(primaryThumbnailUrl(incomingMedia));
  const existingThumbnail = primaryThumbnailUrl(
    existingManifest,
    existing?.image_url,
    existing?.url
  );
  const extraLegacyImages =
    !existingThumbnail && !hasIncomingThumbnail
      ? (update.extraImageUrls ?? []).map((url) => ({
          type: "image" as const,
          url,
        }))
      : [];
  const manifest = buildMediaManifest(
    [...existingManifest.assets, ...incomingMedia.assets, ...extraLegacyImages],
    { articleUrls }
  );
  const imageUrl = primaryThumbnailUrl(
    manifest,
    existing?.image_url,
    existing?.url
  );
  return { topics, manifest, imageUrl };
}
