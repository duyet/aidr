import { effectiveSourceSpec } from "./sources/catalog.js";

const TOP_LIST_MAX_FAMILY_SHARE = 0.3;

export function sourceFamily(sourceId: string, url?: string): string {
  const spec = effectiveSourceSpec(sourceId, url);
  return spec?.family ?? spec?.id ?? sourceId;
}

export function familyCapFor(
  limit: number,
  share = TOP_LIST_MAX_FAMILY_SHARE
): number {
  return Math.max(1, Math.ceil(limit * share));
}

export function pickDiverse<T extends { source_id: string }>(
  candidates: readonly T[],
  opts: {
    limit: number;
    maxPerFamily?: number;
    initialCounts?: ReadonlyMap<string, number>;
  }
): T[] {
  const { limit } = opts;
  const maxPerFamily = opts.maxPerFamily ?? familyCapFor(limit);
  const counts = new Map(opts.initialCounts ?? []);
  const picked: T[] = [];
  const skipped: T[] = [];
  for (const row of candidates) {
    if (picked.length >= limit) break;
    const family = sourceFamily(row.source_id);
    const used = counts.get(family) ?? 0;
    if (used >= maxPerFamily) {
      skipped.push(row);
      continue;
    }
    counts.set(family, used + 1);
    picked.push(row);
  }
  return [...picked, ...skipped.slice(0, limit - picked.length)];
}

export function familyCounts(
  rows: readonly { source_id: string; n: number }[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { source_id, n } of rows) {
    const family = sourceFamily(source_id);
    counts.set(family, (counts.get(family) ?? 0) + n);
  }
  return counts;
}
