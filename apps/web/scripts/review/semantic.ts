/**
 * Prints what the semantic duplicate check saw, to pick its two thresholds
 * (ALGORITHM.md "Semantic matching"). SELECT only (`wranglerSelect`).
 *
 * `merged` is what the pipeline did, not the truth: read the listed pairs. A
 * pair counts only when a model judged it (`llm_model` set) in shadow mode.
 *
 * Run (cwd: repo root):
 *   pnpm --filter @aidr/web exec tsx scripts/review/semantic.ts [--days 14] [--duplicate 0.92] [--different 0.6]
 */
import { fileURLToPath } from "node:url";
import { wranglerSelect } from "../cf-d1";

export interface PairRow {
  item_id: string;
  other_id: string;
  other_kind: string;
  title: string | null;
  other_title: string | null;
  score: number | null;
  verdict: string;
  merged: number;
}

const LIST = 25;

export function loadPairs(days: number): PairRow[] {
  if (!Number.isInteger(days) || days < 1 || days > 30) {
    throw new Error(`bad --days ${days}`);
  }
  return wranglerSelect(
    `SELECT p.item_id, p.other_id, p.other_kind, a.title, b.title AS other_title, p.score,
            p.verdict, p.merged
       FROM semantic_pairs p
       LEFT JOIN items a ON a.id = p.item_id
       LEFT JOIN items b ON b.id = p.other_id
      WHERE p.mode = 'shadow' AND p.llm_model IS NOT NULL
        AND p.created_at >= unixepoch() - ${days * 86_400}`
  ) as unknown as PairRow[];
}

export function formatPairs(
  rows: readonly PairRow[],
  { duplicate, different }: { duplicate: number; different: number }
): string {
  const scored = rows
    .flatMap((r) => (r.score === null ? [] : [{ ...r, score: r.score }]))
    .sort((a, b) => b.score - a.score);
  const lines = ["score        pairs  merged"];
  for (let low = 95; low >= 0; low -= 5) {
    const bucket = scored.filter(
      (r) => Math.min(95, Math.floor(r.score * 20 + 1e-9) * 5) === low
    );
    if (bucket.length === 0) continue;
    const merged = bucket.filter((r) => r.merged).length;
    lines.push(
      `${(low / 100).toFixed(2)}-${((low + 5) / 100).toFixed(2)}  ${String(bucket.length).padStart(6)}  ${String(merged).padStart(6)}`
    );
  }
  const list = (title: string, picked: readonly PairRow[]) => {
    lines.push("", `${title}: ${picked.length}`);
    for (const r of picked.slice(0, LIST)) {
      lines.push(
        `  ${r.score === null ? "  -  " : r.score.toFixed(3)} ${r.verdict}  ${r.title ?? r.item_id} | ${r.other_title ?? r.other_id}`
      );
    }
  };
  list(
    `At or above ${duplicate}, past the guards, not merged today (new false merges?)`,
    scored.filter(
      (r) => r.score >= duplicate && !r.merged && r.verdict !== "guarded"
    )
  );
  list(
    `Below ${different}, merged today (merges that would be lost?)`,
    scored.filter((r) => r.score < different && r.merged).reverse()
  );
  list(
    "Merged today, not returned by the vector search",
    rows.filter((r) => r.score === null)
  );
  const best = new Map<string, number>();
  for (const r of scored) {
    const items =
      r.other_kind === "new" ? [r.item_id, r.other_id] : [r.item_id];
    for (const id of items) if (!best.has(id)) best.set(id, r.score);
  }
  const clear = [...best.values()].filter((s) => s < different).length;
  lines.push(
    "",
    `${best.size} items; ${clear} have no pair at or above ${different} and could skip the model`
  );
  return lines.join("\n");
}

function main(argv: readonly string[]): void {
  const option = (name: string, fallback: number) => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 ? Number(argv[at + 1]) : fallback;
  };
  console.log(
    formatPairs(loadPairs(option("days", 14)), {
      duplicate: option("duplicate", 0.92),
      different: option("different", 0.6),
    })
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
