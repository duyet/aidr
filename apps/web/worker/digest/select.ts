import { familyCapFor, sourceFamily } from "../source-diversity.js";

const EDITION_TOP_TIER_IMPORTANCE = 8;
export const EDITION_WEAK_IMPORTANCE = 5;
export const EDITION_TOP_TIER_LIFT = 1;
export const CONTENTION_DEPTH = 2;

interface EditionCandidate {
  source_id: string;
  llm_importance: number | null;
}

export function editionFamilyCeiling(limit: number): number {
  return familyCapFor(limit) + EDITION_TOP_TIER_LIFT;
}

export function selectEdition<T extends EditionCandidate>(
  candidates: readonly T[],
  opts: { limit: number }
): T[] {
  const { limit } = opts;
  const cap = familyCapFor(limit);
  const ceiling = editionFamilyCeiling(limit);
  const reach = Math.min(candidates.length, limit * CONTENTION_DEPTH);
  const families = candidates.map((row) => sourceFamily(row.source_id));
  const importance = (i: number) => candidates[i].llm_importance ?? 0;
  const topTier = (i: number) => importance(i) >= EDITION_TOP_TIER_IMPORTANCE;

  const topTierPerFamily = new Map<string, number>();
  for (let i = 0; i < reach; i++) {
    if (!topTier(i)) continue;
    const n = topTierPerFamily.get(families[i]) ?? 0;
    topTierPerFamily.set(families[i], Math.min(ceiling, n + 1));
  }
  let reserved = 0;
  for (const n of topTierPerFamily.values()) reserved += n;
  let room = limit - reserved;

  const counts = new Map<string, number>();
  const picked = new Set<number>();
  const fill = (end: number, accepts: (i: number, used: number) => boolean) => {
    for (let i = 0; i < end && picked.size < limit; i++) {
      if (picked.has(i)) continue;
      const used = counts.get(families[i]) ?? 0;
      if (!accepts(i, used)) continue;
      counts.set(families[i], used + 1);
      picked.add(i);
    }
  };

  fill(reach, (i, used) => {
    if (topTier(i)) return used < ceiling;
    if (importance(i) < EDITION_WEAK_IMPORTANCE || used >= cap || room <= 0)
      return false;
    room--;
    return true;
  });
  fill(
    reach,
    (i, used) => importance(i) >= EDITION_WEAK_IMPORTANCE && used < cap
  );
  fill(candidates.length, (_, used) => used < cap);
  fill(candidates.length, () => true);
  return [...picked].sort((a, b) => a - b).map((i) => candidates[i]);
}
