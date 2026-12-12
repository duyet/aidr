import type { HealthIssue } from "./health.js";

const IMAGE_COVERAGE_MIN_BASELINE = 0.6;
const IMAGE_COVERAGE_MIN_BASELINE_ITEMS = 21;
export const IMAGE_COVERAGE_MIN_ITEMS = 4;
const IMAGE_COVERAGE_COLLAPSE_RATIO = 0.5;

export const IMAGE_COVERAGE_KEY_PREFIX = "image-coverage:";

export function imageCoverageKey(sourceId: string): string {
  return `${IMAGE_COVERAGE_KEY_PREFIX}${sourceId}`;
}

export interface ImageCoverageRow {
  source: string;
  items24h: number;
  usable24h: number;
  items7d: number;
  usable7d: number;
}

export const IMAGE_COVERAGE_SQL = `SELECT src AS source,
    SUM(published_at >= unixepoch('now', '-1 day')) AS items24h,
    SUM(CASE WHEN published_at >= unixepoch('now', '-1 day') AND usable = 1 THEN 1 ELSE 0 END) AS usable24h,
    COUNT(*) AS items7d,
    SUM(usable) AS usable7d
  FROM (
    SELECT source_id AS src, published_at,
      CASE WHEN (image_url IS NOT NULL AND image_url != '')
        OR (json_valid(media_manifest) AND EXISTS (
          SELECT 1 FROM json_each(media_manifest, '$.assets') a
          WHERE json_extract(a.value, '$.type') = 'image'
            OR (json_extract(a.value, '$.type') = 'video'
              AND COALESCE(json_extract(a.value, '$.poster_url'), '') != '')
        )) THEN 1 ELSE 0 END AS usable
    FROM items
    WHERE status = 'published' AND published_at >= unixepoch('now', '-7 days')
  )
  GROUP BY src ORDER BY items7d DESC`;

function share(usable: number, items: number): number {
  return items > 0 ? usable / items : 0;
}

export function formatCoverage(row: ImageCoverageRow): string {
  const pct = (u: number, n: number) =>
    n > 0 ? `${Math.round((u / n) * 100)}%` : "n/a";
  return `${row.source}: ${pct(row.usable24h, row.items24h)} (${row.usable24h}/${row.items24h}) in 24h, ${pct(row.usable7d, row.items7d)} (${row.usable7d}/${row.items7d}) in 7d`;
}

export function evaluateImageCoverage(
  rows: ImageCoverageRow[],
  alerted: ReadonlySet<string>
): HealthIssue[] {
  const issues: HealthIssue[] = [];
  for (const row of rows) {
    if (row.items7d < IMAGE_COVERAGE_MIN_BASELINE_ITEMS) continue;
    if (row.items24h < IMAGE_COVERAGE_MIN_ITEMS) continue;
    const baseline = share(row.usable7d, row.items7d);
    if (baseline < IMAGE_COVERAGE_MIN_BASELINE) continue;
    const recent = share(row.usable24h, row.items24h);
    if (recent >= baseline * IMAGE_COVERAGE_COLLAPSE_RATIO) continue;
    const key = imageCoverageKey(row.source);
    if (alerted.has(key)) continue;
    issues.push({
      key,
      severity: "warning",
      title: "Source image coverage collapsed",
      detail: `${row.source}: ${row.usable24h} of ${row.items24h} items had an image in 24h (${Math.round(recent * 100)}%), against ${Math.round(baseline * 100)}% over 7 days`,
      evidence: [formatCoverage(row)],
    });
  }
  return issues;
}
