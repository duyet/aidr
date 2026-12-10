#!/usr/bin/env tsx
/**
 * Media rating check over the live feed (read-only).
 *
 * Usage (from apps/web):
 *   pnpm exec tsx scripts/media-rating-eval.ts --out <dir> [--pages 12]
 *        [--in <items.json>]
 *
 * Reads the public https://aidr.today/api/feed a week a page, or a saved
 * array of feed items, and runs each story's served picture and manifest
 * through this checkout's `publicStoryMedia`. Writes results.json (counts,
 * every dropped or reordered asset with its rating) and dropped.md to --out.
 * The feed already carries the deployed rules, so the "before" column is
 * what production serves and "after" is what this checkout would serve.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type MediaAsset, publicStoryMedia } from "../worker/media.js";
import { rateImageUrl, rateVideoUrl } from "../worker/media-rating.js";

interface FeedItem {
  id: string;
  url: string;
  title: string;
  image_url?: string | null;
  media_manifest?: { assets: MediaAsset[] };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function readFeed(pages: number): Promise<FeedItem[]> {
  const items = new Map<string, FeedItem>();
  let before: string | undefined;
  for (let page = 0; page < pages; page++) {
    const query = before ? `&before=${before}` : "";
    const response = await fetch(
      `https://aidr.today/api/feed?days=7&lang=en${query}`
    );
    if (!response.ok) throw new Error(`feed ${response.status}`);
    const body = (await response.json()) as {
      days: { date: string; items: FeedItem[] }[];
      hasMore: boolean;
    };
    for (const day of body.days) {
      for (const item of day.items) items.set(item.id, item);
    }
    const last = body.days.at(-1)?.date;
    if (!body.hasMore || !last || last === before) break;
    before = last;
  }
  return [...items.values()];
}

function assetsOf(item: {
  image_url?: string | null;
  media_manifest?: { assets: MediaAsset[] };
}): MediaAsset[] {
  const assets = [...(item.media_manifest?.assets ?? [])];
  if (item.image_url && !assets.some((asset) => asset.url === item.image_url)) {
    const poster = assets.some(
      (asset) => asset.type === "video" && asset.poster_url === item.image_url
    );
    if (!poster) assets.unshift({ type: "image", url: item.image_url });
  }
  return assets;
}

async function main(): Promise<void> {
  const out = arg("--out");
  if (!out) throw new Error("--out <dir> is required");
  const saved = arg("--in");
  const items: FeedItem[] = saved
    ? JSON.parse(readFileSync(saved, "utf8"))
    : await readFeed(Number(arg("--pages") ?? 12));

  const count = { stories: items.length, pictured: 0, images: 0, videos: 0 };
  const before = { ...count };
  const after = { ...count };
  const dropped: {
    id: string;
    title: string;
    article: string;
    type: string;
    url: string;
    score: number;
    reasons: string[];
    was_thumbnail: boolean;
  }[] = [];
  let lostPicture = 0;
  let newThumbnail = 0;

  for (const item of items) {
    const served = assetsOf(item);
    const next = publicStoryMedia(
      item.media_manifest ?? null,
      item.image_url ?? null,
      item.url
    );
    const kept = assetsOf(next);
    for (const [side, assets, thumb] of [
      [before, served, item.image_url],
      [after, kept, next.image_url],
    ] as const) {
      if (thumb) side.pictured++;
      side.images += assets.filter((asset) => asset.type === "image").length;
      side.videos += assets.filter((asset) => asset.type === "video").length;
    }
    if (item.image_url && !next.image_url) lostPicture++;
    else if (item.image_url && item.image_url !== next.image_url)
      newThumbnail++;
    const keptUrls = new Set(kept.map((asset) => asset.url));
    for (const asset of served) {
      if (keptUrls.has(asset.url)) continue;
      const rating =
        asset.type === "video"
          ? rateVideoUrl(asset.url)
          : rateImageUrl(asset.url, { articleUrls: [item.url] });
      dropped.push({
        id: item.id,
        title: item.title,
        article: item.url,
        type: asset.type,
        url: asset.url,
        score: rating.score,
        reasons: rating.reasons,
        was_thumbnail: asset.url === item.image_url,
      });
    }
  }

  const byReason: Record<string, number> = {};
  for (const drop of dropped) {
    const key = drop.reasons.join("+") || "fallback_or_duplicate";
    byReason[key] = (byReason[key] ?? 0) + 1;
  }
  mkdirSync(out, { recursive: true });
  const summary = {
    before,
    after,
    dropped: dropped.length,
    stories_that_lost_their_picture: lostPicture,
    stories_with_another_thumbnail: newThumbnail,
    by_reason: byReason,
  };
  writeFileSync(
    path.join(out, "results.json"),
    JSON.stringify({ summary, dropped }, null, 2)
  );
  writeFileSync(
    path.join(out, "dropped.md"),
    dropped
      .map(
        (drop) =>
          `- ${drop.score} ${drop.reasons.join("+") || "fallback_or_duplicate"}${drop.was_thumbnail ? " THUMB" : ""} ${drop.type} ${drop.url}\n  ${drop.title} <${drop.article}>`
      )
      .join("\n")
  );
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
