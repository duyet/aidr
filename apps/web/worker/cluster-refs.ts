export interface ClusterRefCounts {
  calls: number;
  newAnswered: number;
  newKept: number;
  existingAnswered: number;
  existingKept: number;
  existingNotString: number;
  existingNearMiss: number;
  emptied: number;
}

export const EMPTY_CLUSTER_REFS: ClusterRefCounts = {
  calls: 0,
  newAnswered: 0,
  newKept: 0,
  existingAnswered: 0,
  existingKept: 0,
  existingNotString: 0,
  existingNearMiss: 0,
  emptied: 0,
};

const FIELDS = Object.keys(EMPTY_CLUSTER_REFS) as (keyof ClusterRefCounts)[];

export function addClusterRefs(
  a: ClusterRefCounts,
  b: ClusterRefCounts
): ClusterRefCounts {
  const out = { ...a };
  for (const field of FIELDS) out[field] += b[field];
  return out;
}

export type ClusterRefTally = Record<string, ClusterRefCounts>;

export function tallyClusterRefs(
  model: string | null,
  refs: ClusterRefCounts | null
): ClusterRefTally {
  return model && refs ? { [model]: refs } : {};
}

const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;

function parseCounts(value: unknown): ClusterRefCounts | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const out = { ...EMPTY_CLUSTER_REFS };
  for (const field of FIELDS) {
    const n = count(record[field]);
    if (n === null) return null;
    out[field] = n;
  }
  return out.calls > 0 ? out : null;
}

export function parseClusterRefs(json: unknown): ClusterRefTally {
  let value = json;
  if (typeof json === "string") {
    try {
      value = JSON.parse(json);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const tally: ClusterRefTally = {};
  for (const [model, counts] of Object.entries(value)) {
    const parsed = parseCounts(counts);
    if (parsed) tally[model] = parsed;
  }
  return tally;
}
