import type { ModelReleaseFacts } from "../../model-releases/facts.js";
import {
  HISTORY_BATCH_MAX,
  type ModelHistoryResult,
  type ModelReclassifyResult,
  reclassifyModelReleases,
  writeModelHistory,
} from "../../model-releases/store.js";
import type { Env } from "../../types.js";
import { type HandlerError, writeAudit } from "./common.js";

const RECLASSIFY_DEFAULT = 200;
const RECLASSIFY_MAX = 500;
/** Ten years after the earliest model the timeline lists. */
const EARLIEST_SEC = Date.parse("2015-01-01T00:00:00Z") / 1000;
const KEY_RE = /^(hf|openrouter|epoch):\S{1,200}$/;

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() && value.length <= max
    ? value.trim()
    : null;
}

function url(value: unknown): string | null {
  const raw = text(value, 2000);
  return raw && /^https?:\/\//.test(raw) ? raw : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** One posted fact, checked field by field; null when it cannot be stored. */
export function parseHistoryFact(
  value: unknown,
  nowSec: number
): ModelReleaseFacts | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const key = text(v.key, 240);
  const name = text(v.name, 200);
  const org = text(v.org, 200);
  const releasedAt = v.releasedAt;
  if (!key || !KEY_RE.test(key) || !name || !org) return null;
  if (
    typeof releasedAt !== "number" ||
    !Number.isInteger(releasedAt) ||
    releasedAt < EARLIEST_SEC ||
    releasedAt > nowSec + 86400
  )
    return null;
  const weightsUrl = url(v.weightsUrl);
  const apiUrl = url(v.apiUrl);
  const sourceUrl = url(v.sourceUrl);
  if (!weightsUrl && !apiUrl && !sourceUrl) return null;
  return {
    key,
    name,
    org,
    releasedAt,
    weightsUrl,
    apiUrl,
    license: text(v.license, 200),
    params: num(v.params),
    contextTokens: num(v.contextTokens),
    priceInPerM: null,
    priceOutPerM: null,
    task: text(v.task, 200),
    paperIds: [],
    benchmarks: [],
    sourceUrl,
    openWeights: typeof v.openWeights === "boolean" ? v.openWeights : null,
    baseModel: text(v.baseModel, 200),
    notable: v.notable === true,
    description: null,
    reasoning: null,
  };
}

/**
 * `POST /api/admin/models/backfill` `{releases}`: up to
 * `HISTORY_BATCH_MAX` model release facts from a history source (the
 * `backfill-models` agent command reads Epoch AI). Each is checked, then
 * upserted with the same rules as the ingest step, matched to a stored
 * model of the same lab and name. Idempotent.
 */
export async function backfillModelHistory(
  env: Env,
  input: { releases?: unknown },
  actor: string | null
): Promise<(ModelHistoryResult & { rejected: number }) | HandlerError> {
  const { releases } = input;
  if (!Array.isArray(releases))
    return { error: "releases must be an array", status: 400 };
  if (releases.length > HISTORY_BATCH_MAX)
    return {
      error: `at most ${HISTORY_BATCH_MAX} releases per call`,
      status: 400,
    };
  const nowSec = Math.floor(Date.now() / 1000);
  const facts = releases.flatMap((r) => {
    const fact = parseHistoryFact(r, nowSec);
    return fact ? [fact] : [];
  });
  const result = await writeModelHistory(env.DB, facts, nowSec);
  await writeAudit(
    env,
    "models.backfill",
    `received=${releases.length} inserted=${result.inserted} merged=${result.merged}`,
    actor
  );
  return { ...result, rejected: releases.length - facts.length };
}

/**
 * `POST /api/admin/models/reclassify` `{after?, limit?}`: recompute the
 * flagship flag of stored rows in key order after `after`. Call again with
 * `next` until it is null. Idempotent.
 */
export async function reclassifyModels(
  env: Env,
  input: { after?: unknown; limit?: unknown },
  actor: string | null
): Promise<ModelReclassifyResult | HandlerError> {
  const after = input.after ?? "";
  if (typeof after !== "string")
    return { error: "after must be a string", status: 400 };
  const limit = input.limit ?? RECLASSIFY_DEFAULT;
  if (
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > RECLASSIFY_MAX
  )
    return { error: `limit must be 1 to ${RECLASSIFY_MAX}`, status: 400 };
  const result = await reclassifyModelReleases(env.DB, after, limit);
  await writeAudit(
    env,
    "models.reclassify",
    `after=${after} scanned=${result.scanned} changed=${result.changed}`,
    actor
  );
  return result;
}
