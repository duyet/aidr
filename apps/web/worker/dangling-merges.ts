import type { HealthIssue } from "./health.js";
import { DANGLING_MERGE_KEY } from "./owner-alerts.js";
import { DANGLING_WHERE } from "./unmerge/load.js";

export const DANGLING_MERGE_WINDOW = "-2 days";

const SAMPLE_ROWS = 5;

export interface DanglingMerges {
  total: number;
  sample: { id: string; sourceId: string; duplicateOf: string }[];
}

export const DANGLING_MERGES_SQL = `SELECT id, source_id, duplicate_of,
    COUNT(*) OVER () AS total
  FROM items
  WHERE ${DANGLING_WHERE} AND fetched_at >= unixepoch('now', '${DANGLING_MERGE_WINDOW}')
  ORDER BY fetched_at DESC LIMIT ${SAMPLE_ROWS}`;

export function danglingMergesFromRows(
  rows: readonly Record<string, unknown>[]
): DanglingMerges {
  return {
    total: Number(rows[0]?.total) || 0,
    sample: rows.map((row) => ({
      id: String(row.id),
      sourceId: String(row.source_id),
      duplicateOf: String(row.duplicate_of),
    })),
  };
}

export function evaluateDanglingMerges(
  found: DanglingMerges,
  alerted: ReadonlySet<string>
): HealthIssue[] {
  if (found.total === 0 || alerted.has(DANGLING_MERGE_KEY)) return [];
  return [
    {
      key: DANGLING_MERGE_KEY,
      severity: "error",
      title: "Merged stories point at no item",
      detail: `${found.total} merged rows fetched in the last 2 days have a duplicate_of that is no items row, so those stories are hidden and no row holds their sources`,
      evidence: found.sample.map(
        (row) =>
          `${row.id.slice(0, 8)} [${row.sourceId}] duplicate_of ${JSON.stringify(row.duplicateOf)}`
      ),
    },
  ];
}
