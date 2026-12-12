import { isPaperDate, shiftPaperDate } from "../../../src/lib/paper.js";
import {
  BACKFILL_MAX_DAYS,
  backfillPaperDates,
  backfillPaperModels,
  type PaperBackfillResult,
  type PaperModelBackfillResult,
} from "../../papers/store.js";
import type { Env } from "../../types.js";
import { type HandlerError, writeAudit } from "./common.js";

/** Model releases read per call: one Hugging Face request each. */
const MODEL_PAGE_DEFAULT = 40;
const MODEL_PAGE_MAX = 80;

/**
 * `POST /api/admin/papers/backfill` `{from, to}`: the Daily Papers of each
 * date from `from` to `to` (at most 31, none after today) into the paper
 * catalog, then the story links of items fetched in that span. Idempotent.
 */
export async function backfillPapers(
  env: Env,
  input: { from?: unknown; to?: unknown },
  actor: string | null
): Promise<PaperBackfillResult | HandlerError> {
  const { from, to } = input;
  if (typeof from !== "string" || !isPaperDate(from))
    return { error: "from must be YYYY-MM-DD", status: 400 };
  if (typeof to !== "string" || !isPaperDate(to))
    return { error: "to must be YYYY-MM-DD", status: 400 };
  const today = new Date().toISOString().slice(0, 10);
  if (from > to || to > today)
    return { error: "need from <= to <= today (UTC)", status: 400 };
  const dates: string[] = [];
  for (let d = from; d <= to; d = shiftPaperDate(d, 1)) {
    dates.push(d);
    if (dates.length > BACKFILL_MAX_DAYS)
      return {
        error: `at most ${BACKFILL_MAX_DAYS} days per call`,
        status: 400,
      };
  }
  const result = await backfillPaperDates(env.DB, dates, Date.now());
  await writeAudit(
    env,
    "papers.backfill",
    `${from}..${to} papers=${result.papers} links=${result.links}`,
    actor
  );
  return result;
}

/**
 * `POST /api/admin/papers/backfill-models` `{after?, limit?}`: model links
 * for Hugging Face releases in key order after `after`. Call again with
 * `next` until it is null. Idempotent.
 */
export async function backfillPaperModelLinks(
  env: Env,
  input: { after?: unknown; limit?: unknown },
  actor: string | null
): Promise<PaperModelBackfillResult | HandlerError> {
  const after = input.after ?? "";
  if (typeof after !== "string")
    return { error: "after must be a string", status: 400 };
  const limit = input.limit ?? MODEL_PAGE_DEFAULT;
  if (
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MODEL_PAGE_MAX
  )
    return { error: `limit must be 1 to ${MODEL_PAGE_MAX}`, status: 400 };
  const result = await backfillPaperModels(env.DB, after, limit);
  await writeAudit(
    env,
    "papers.backfill-models",
    `after=${after} scanned=${result.scanned} links=${result.links}`,
    actor
  );
  return result;
}
