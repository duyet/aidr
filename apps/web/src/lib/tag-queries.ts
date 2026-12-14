import type { DbReader } from "./db";
import { FACETS, type Facet, facetLabel, isFacet } from "./tag-facets";
import { type TagVelocity, type TagWindowRow, tagVelocity } from "./trends";
import type { Lang } from "./types";

export const TAG_COUNT_DAYS_DEFAULT = 7;
export const TAG_COUNT_DAYS_MAX = 30;
const DAY_S = 86_400;

export interface FacetCount {
  value: string;
  label: string;
  count: number;
}

export interface TrendingTag extends TagVelocity {
  label: string;
}

/** The body of `GET /api/tags`. */
export interface TagsResponse {
  lang: Lang;
  days: number;
  from: string;
  facets: Record<Facet, FacetCount[]>;
  trending: TrendingTag[];
}

const FACET_COUNTS_SQL = `SELECT t.facet AS facet, t.value AS value, COUNT(*) AS n
  FROM item_tags t JOIN items i ON i.id = t.item_id
  WHERE t.day >= ?1 AND i.status = 'published'
  GROUP BY t.facet, t.value`;

const TAG_WINDOW_SQL = `SELECT t.facet AS facet, t.value AS value,
       SUM(CASE WHEN i.fetched_at >= ?2 THEN 1 ELSE 0 END) AS last24h,
       SUM(CASE WHEN i.fetched_at < ?2 THEN 1 ELSE 0 END) AS prior7d
  FROM item_tags t JOIN items i ON i.id = t.item_id
  WHERE t.day >= ?1 AND t.facet IN ('entity', 'kind')
    AND i.status = 'published' AND i.fetched_at >= ?3
  GROUP BY t.facet, t.value`;

function utcDay(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

export function parseTagDays(raw: string | null): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n)
    ? Math.min(TAG_COUNT_DAYS_MAX, Math.max(1, n))
    : TAG_COUNT_DAYS_DEFAULT;
}

export function facetCountsFromRows(
  rows: readonly { facet: unknown; value: unknown; n: unknown }[],
  lang: Lang
): Record<Facet, FacetCount[]> {
  const out = Object.fromEntries(
    FACETS.map((f) => [f, [] as FacetCount[]])
  ) as Record<Facet, FacetCount[]>;
  for (const row of rows) {
    if (!isFacet(row.facet) || typeof row.value !== "string") continue;
    out[row.facet].push({
      value: row.value,
      label: facetLabel(row.facet, row.value, lang),
      count: Number(row.n) || 0,
    });
  }
  for (const facet of FACETS) {
    out[facet].sort(
      (a, b) => b.count - a.count || a.value.localeCompare(b.value)
    );
  }
  return out;
}

export async function loadTags(
  db: DbReader,
  opts: { days: number; lang: Lang; nowSec: number }
): Promise<TagsResponse> {
  const from = utcDay(opts.nowSec - opts.days * DAY_S);
  const windowStart = opts.nowSec - (1 + 7) * DAY_S;
  const [counts, window] = await db.batch([
    db.prepare(FACET_COUNTS_SQL).bind(from),
    db
      .prepare(TAG_WINDOW_SQL)
      .bind(utcDay(windowStart), opts.nowSec - DAY_S, windowStart),
  ]);
  const windowRows = ((window?.results ?? []) as Record<string, unknown>[]).map(
    (r): TagWindowRow => ({
      facet: String(r.facet),
      value: String(r.value),
      last24h: Number(r.last24h) || 0,
      prior7d: Number(r.prior7d) || 0,
    })
  );
  return {
    lang: opts.lang,
    days: opts.days,
    from,
    facets: facetCountsFromRows(
      (counts?.results ?? []) as {
        facet: unknown;
        value: unknown;
        n: unknown;
      }[],
      opts.lang
    ),
    trending: tagVelocity(windowRows).map((t) => ({
      ...t,
      label: isFacet(t.facet)
        ? facetLabel(t.facet, t.value, opts.lang)
        : t.value,
    })),
  };
}
