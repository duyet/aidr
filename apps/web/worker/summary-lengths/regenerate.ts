import type { Env } from "../types.js";
import { isStoryId } from "../votes.js";
import { GENERATED_LENGTHS } from "./parse.js";
import { repairsLeft, rewriteKey } from "./repair.js";
import { ensureSummaryLengths } from "./step.js";

const JUDGE_FIX = [
  "a review found the text not faithful to the story or missing its main fact",
];

export type RegenerateResult =
  | { rewritten: number; rejected: number; reason: string }
  | { error: string; status: number };

/**
 * POST /api/admin/summaries/regenerate: write one very short or medium version
 * again. The same bounds as a report rewrite: a row once (repaired_at), and
 * inside the 20 repairs a day.
 */
export async function regenerateSummary(
  env: Env,
  body: unknown
): Promise<RegenerateResult> {
  const raw =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const { item_id: itemId, lang, length } = raw;
  if (typeof itemId !== "string" || !isStoryId(itemId)) {
    return { error: "item_id: a story id", status: 400 };
  }
  if (lang !== "en" && lang !== "vi") {
    return { error: "lang: en or vi", status: 400 };
  }
  const generated = GENERATED_LENGTHS.find((l) => l === length);
  if (!generated) {
    return { error: "length: very_short or medium", status: 400 };
  }
  const row = await env.DB.prepare(
    "SELECT repaired_at FROM story_summaries WHERE item_id = ? AND lang = ? AND length = ?"
  )
    .bind(itemId, lang, generated)
    .first<{ repaired_at: number | null }>();
  if (!row) return { error: "no such version", status: 404 };
  if (row.repaired_at !== null) {
    return { error: "this version was already rewritten once", status: 409 };
  }
  const nowMs = Date.now();
  if ((await repairsLeft(env.DB, nowMs)) <= 0) {
    return { error: "20 repairs a day are used", status: 429 };
  }
  const stats = await ensureSummaryLengths(env, {
    nowMs,
    forced: new Map([[rewriteKey(itemId, lang, generated), JUDGE_FIX]]),
  });
  return {
    rewritten: stats.written,
    rejected: stats.rejected,
    reason: stats.reason,
  };
}
