/**
 * Prints the "More on this" rows of recent stored stories so a person can judge
 * them (ALGORITHM.md §10g). SELECT only (`wranglerSelect`), no writes, no LLM.
 * Two things are checked by machine and marked: a row from the same audience
 * day as its story, and a row whose story is no longer published. "Would a
 * reader call this unrelated" is the judged part.
 *
 * Run (cwd: repo root):
 *   pnpm --filter @aidr/web exec tsx scripts/review/related.ts [--stories 30]
 */
import { fileURLToPath } from "node:url";
import { audienceDay } from "../../worker/related/match";
import { wranglerSelect } from "../cf-d1";

interface Row {
  item_id: string;
  title: string;
  published_at: number;
  related_id: string;
  related_title: string;
  related_published_at: number;
  related_status: string;
  reason: string;
  org: string | null;
  score: number;
}

export function loadRelated(stories: number): Row[] {
  if (!Number.isInteger(stories) || stories < 1 || stories > 200) {
    throw new Error(`bad --stories ${stories}`);
  }
  return wranglerSelect(
    `SELECT r.item_id, i.title, i.published_at, r.related_id,
            o.title AS related_title, o.published_at AS related_published_at,
            o.status AS related_status, r.reason, r.org, r.score
       FROM story_related r
       JOIN items i ON i.id = r.item_id
       JOIN items o ON o.id = r.related_id
      WHERE r.item_id IN (
        SELECT item_id FROM story_related_checked ORDER BY checked_at DESC LIMIT ${stories})
      ORDER BY i.published_at DESC, r.score DESC`
  ) as unknown as Row[];
}

export function formatRelated(rows: readonly Row[]): string {
  const lines: string[] = [];
  let current = "";
  let sameDay = 0;
  let unpublished = 0;
  for (const r of rows) {
    if (r.item_id !== current) {
      current = r.item_id;
      lines.push("", r.title);
    }
    const flags: string[] = [];
    if (audienceDay(r.published_at) === audienceDay(r.related_published_at)) {
      flags.push("SAME DAY");
      sameDay++;
    }
    if (r.related_status !== "published") {
      flags.push(`NOT PUBLISHED (${r.related_status})`);
      unpublished++;
    }
    lines.push(
      `  ${r.reason}${r.org ? ` (${r.org})` : ""} ${r.score.toFixed(2)}  ${r.related_title}${flags.length ? `  [${flags.join(", ")}]` : ""}`
    );
  }
  lines.push(
    "",
    `${rows.length} rows, ${sameDay} same-day, ${unpublished} unpublished`
  );
  return lines.join("\n");
}

function main(argv: readonly string[]): void {
  const at = argv.indexOf("--stories");
  const stories = at >= 0 ? Number(argv[at + 1]) : 30;
  console.log(formatRelated(loadRelated(stories)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
