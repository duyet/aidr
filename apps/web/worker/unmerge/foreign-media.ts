import { isTitleNearDuplicate, significantTitleTokens } from "../dedupe.js";
import {
  canonicalizeMediaUrl,
  isGeneratedOgCard,
  type MediaAsset,
  mediaIdentityKey,
  parseMediaManifest,
} from "../media.js";

export interface MediaCheckRow {
  id: string;
  source_id: string;
  url: string;
  title: string;
  image_url: string | null;
  media_manifest: string | null;
}

type OverlapBucket = "near-duplicate" | "shared-2+" | "shared-0-1";

interface CarriedMedia {
  canonicalId: string;
  mergedId: string;
  bucket: OverlapBucket;
  via: "image" | "share-card";
  leads: boolean;
}

interface ForeignMediaReport {
  pairs: Record<OverlapBucket, number>;
  canonicals: Record<OverlapBucket, number>;
  leadingCanonicals: string[];
  leadingShared2Plus: number;
}

function sharedTokens(a: string, b: string): number {
  const tb = significantTitleTokens(b);
  return [...significantTitleTokens(a)].filter((t) => tb.has(t)).length;
}

function overlapBucket(
  canonicalTitle: string,
  memberTitle: string
): OverlapBucket {
  if (isTitleNearDuplicate(canonicalTitle, memberTitle))
    return "near-duplicate";
  return sharedTokens(canonicalTitle, memberTitle) >= 2
    ? "shared-2+"
    : "shared-0-1";
}

function pageSlug(url: string): string | null {
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop();
    return last ? last.replace(/\.[a-z0-9]+$/i, "").toLowerCase() : null;
  } catch {
    return null;
  }
}

function identity(asset: MediaAsset): string | null {
  const url = asset.type === "image" ? asset.url : asset.poster_url;
  const canonical = canonicalizeMediaUrl(url);
  return canonical ? mediaIdentityKey("image", canonical) : null;
}

export function carriedMedia(
  canonical: MediaCheckRow,
  members: readonly MediaCheckRow[]
): CarriedMedia[] {
  const assets = parseMediaManifest(
    canonical.media_manifest,
    canonical.image_url,
    canonical.url
  ).assets;
  const lead = assets[0] ? identity(assets[0]) : null;
  const own = pageSlug(canonical.url);
  const out: CarriedMedia[] = [];
  for (const member of members) {
    const memberImage = member.image_url
      ? mediaIdentityKey("image", canonicalizeMediaUrl(member.image_url) ?? "")
      : null;
    const slug = pageSlug(member.url);
    let hit: { via: CarriedMedia["via"]; key: string | null } | null = null;
    for (const asset of assets) {
      const key = identity(asset);
      if (key !== null && key === memberImage) {
        hit = { via: "image", key };
        break;
      }
      if (
        asset.type === "image" &&
        slug !== null &&
        slug !== own &&
        isGeneratedOgCard(asset.url) &&
        pageSlug(asset.url) === slug
      ) {
        hit = { via: "share-card", key };
        break;
      }
    }
    if (!hit) continue;
    out.push({
      canonicalId: canonical.id,
      mergedId: member.id,
      bucket: overlapBucket(canonical.title, member.title),
      via: hit.via,
      leads: hit.key !== null && hit.key === lead,
    });
  }
  return out;
}

export function reportForeignMedia(
  canonicals: readonly MediaCheckRow[],
  membersOf: ReadonlyMap<string, readonly MediaCheckRow[]>
): ForeignMediaReport {
  const report: ForeignMediaReport = {
    pairs: { "near-duplicate": 0, "shared-2+": 0, "shared-0-1": 0 },
    canonicals: { "near-duplicate": 0, "shared-2+": 0, "shared-0-1": 0 },
    leadingCanonicals: [],
    leadingShared2Plus: 0,
  };
  for (const canonical of canonicals) {
    const carried = carriedMedia(canonical, membersOf.get(canonical.id) ?? []);
    const buckets = new Set<OverlapBucket>();
    for (const pair of carried) {
      report.pairs[pair.bucket]++;
      buckets.add(pair.bucket);
    }
    for (const bucket of buckets) report.canonicals[bucket]++;
    if (carried.some((p) => p.leads && p.bucket === "shared-0-1")) {
      report.leadingCanonicals.push(canonical.id);
    }
    if (carried.some((p) => p.leads && p.bucket === "shared-2+")) {
      report.leadingShared2Plus++;
    }
  }
  return report;
}
