import { contentChanged } from "../../../src/lib/edge-policy.js";
import { prepareLoggedTranslationUpsert } from "../../d1-bind.js";
import { validateIngestMode } from "../../ingest/mode.js";
import { tickIngest } from "../../ingest-schedule.js";
import { setLlmCallLogger, withLlmCallContext } from "../../llm/call-log.js";
import { translateItems } from "../../llm/translate.js";
import {
  createD1LlmCallLogger,
  flushLlmCallWrites,
} from "../../llm-call-log.js";
import {
  RANK_SIGNAL_COLUMNS,
  RANK_SIGNAL_JOIN,
  type RankSignalRow,
  rankScoreForRow,
  rowRankSignals,
} from "../../ranking.js";
import { rescoreItems } from "../../rescore.js";
import {
  applyTagBackfill,
  loadTagBackfill,
  planTagBackfill,
  type TagBackfillPlan,
} from "../../tag-backfill.js";
import { buildTopItemsQuery } from "../../tldr.js";
import type { Env } from "../../types.js";
import type { BatchResult } from "../../unmerge/apply.js";
import { d1Select } from "../../unmerge/load.js";
import { type HandlerError, operationRunId, writeAudit } from "./common.js";

interface TriggerIngestInput {
  force?: unknown;
  dryRun?: unknown;
  steps?: unknown;
}

/** Starts an ingest run. `dryRun` sends no email/Telegram/owner alert and
 * only previews the TL;DR; `steps` runs just those steps (see
 * `worker/ingest/mode.ts`). Bad input is a 400, never a silent full run. */
export async function triggerIngest(
  env: Env,
  input: TriggerIngestInput = {}
): Promise<Awaited<ReturnType<typeof tickIngest>> | HandlerError> {
  if (input.force !== undefined && typeof input.force !== "boolean") {
    return { error: "force must be a boolean", status: 400 };
  }
  const parsed = validateIngestMode(input);
  if (!parsed.ok) return { error: parsed.error, status: 400 };
  const { mode } = parsed;
  const result = await tickIngest(env, { force: input.force === true, mode });
  const tags = [
    mode.dryRun ? "dry-run" : null,
    mode.steps ? `steps=${mode.steps.join(",")}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const outcome = result.skipped
    ? `skipped:${result.reason ?? "ran recently"}`
    : (result.id ?? result.reason ?? "no-id");
  await writeAudit(
    env,
    "ingest.trigger",
    tags ? `${outcome} ${tags}` : outcome
  );
  return {
    ...result,
    ...(mode.dryRun ? { dryRun: true } : {}),
    ...(mode.steps ? { steps: mode.steps } : {}),
  };
}

const DEFAULT_PREVIEW_RANKING_LIMIT = 20;

const MAX_PREVIEW_RANKING_LIMIT = 100;

interface RankingPreviewRow extends RankSignalRow {
  id: string;
  title: string;
  published_at: number;
  llm_relevance: number | null;
  llm_importance: number | null;
  llm_quality: number | null;
  category: string | null;
  rank_score: number | null;
}

/**
 * Read-only view of the ranking the TL;DR and homepage consume: the same
 * published window `ensureDailyTldr` reads (`buildTopItemsQuery`: the last
 * 24h, capped at the end of today ICT), ordered by stored
 * `rank_score`, with every `rankScore` input and the score it would get if
 * re-ranked now (the hourly write step re-ranks today only). No writes.
 */
export async function previewRanking(env: Env, limitParam?: unknown) {
  const parsed = Number(limitParam);
  const limit =
    Number.isFinite(parsed) && parsed > 0
      ? Math.min(Math.floor(parsed), MAX_PREVIEW_RANKING_LIMIT)
      : DEFAULT_PREVIEW_RANKING_LIMIT;
  const now = Date.now();
  const { since, until } = buildTopItemsQuery(now);
  const { results } = await env.DB.prepare(
    `SELECT id, title, published_at,
            llm_relevance, llm_importance, llm_quality, category, rank_score,
            ${RANK_SIGNAL_COLUMNS}
     FROM items ${RANK_SIGNAL_JOIN}
     WHERE status = 'published' AND published_at >= ? AND published_at < ?
     ORDER BY rank_score DESC LIMIT ?`
  )
    .bind(since, until, limit)
    .all<RankingPreviewRow>();
  return {
    since,
    limit,
    items: (results ?? []).map((row, index) => {
      // Reader engagement and source families: what the score counts.
      const signals = rowRankSignals(row);
      return {
        rank: index + 1,
        id: row.id,
        title: row.title,
        source_id: row.source_id,
        published_at: row.published_at,
        rank_score: row.rank_score,
        rank_score_now: rankScoreForRow(row, now),
        inputs: {
          relevance: row.llm_relevance,
          importance: row.llm_importance,
          quality: row.llm_quality,
          points: signals.points,
          comments: signals.comments,
          source_count: signals.sourceCount,
          vote_net: signals.voteNet,
        },
      };
    }),
  };
}

export interface BackfillTagsResult {
  dryRun: boolean;
  counts: { tag: number; noMatch: number; recent: number };
  plan: TagBackfillPlan;
  applied?: BatchResult;
}

/**
 * Re-tags published stories stored with no tags (#770) with `fallbackTags`.
 * Body `{ dryRun? }`. A dry run (the default) returns the plan and writes
 * nothing. Neither calls a model. The apply writes only `items.tags`, as one
 * undoable unmerge batch (`undoUnmerge` with `applied.batchId`). See
 * ALGORITHM.md, "Tag backfill (admin)".
 */
export async function backfillTags(
  env: Env,
  input: { dryRun?: unknown },
  actor: string | null
): Promise<BackfillTagsResult | HandlerError> {
  if (input.dryRun !== undefined && typeof input.dryRun !== "boolean") {
    return { error: "dryRun must be a boolean", status: 400 };
  }
  const { rows, known } = await loadTagBackfill(d1Select(env.DB));
  const plan = planTagBackfill(rows, known, Date.now());
  const counts = {
    tag: plan.tag.length,
    noMatch: plan.noMatch.length,
    recent: plan.recent.length,
  };
  if (input.dryRun !== false) return { dryRun: true, counts, plan };
  const applied = await applyTagBackfill(env.DB, plan);
  await writeAudit(env, "tags.backfill", `batch=${applied.batchId}`, actor);
  return { dryRun: false, counts, plan, applied };
}

interface ReprocessInput {
  steps?: ("score" | "translate")[];
  scope?: "today";
}

interface ReprocessResult {
  processed: number;
  scored: number;
  translated: number;
  tokens: number;
}

interface ReprocessItemRow extends RankSignalRow {
  id: string;
  title: string;
  summary: string | null;
  published_at: number;
  source_lang: "en" | "vi";
  tags: string | null;
  fetched_at: number;
}

function startOfTodayUtcSec(): number {
  return Math.floor(Date.UTC(...splitUtcDate(new Date())) / 1000);
}

function splitUtcDate(d: Date): [number, number, number] {
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

// Isolate-scope guard, not a distributed lock: fine for one admin action.
let reprocessInFlight = false;

export async function reprocessToday(
  env: Env,
  input: ReprocessInput,
  actor: string | null
): Promise<ReprocessResult | HandlerError> {
  if (reprocessInFlight) {
    return { error: "reprocess already running", status: 409 };
  }
  reprocessInFlight = true;
  try {
    const steps = input.steps ?? ["score", "translate"];
    const doScore = steps.includes("score");
    const doTranslate = steps.includes("translate");
    const operationId = operationRunId("reprocess");

    // The operation id is supplied by the explicit async context below, not
    // as a global fallback that could tag an unrelated concurrent call.
    setLlmCallLogger(createD1LlmCallLogger(env));

    const since = startOfTodayUtcSec();
    const { results } = await env.DB.prepare(
      `SELECT id, title, summary, published_at, source_lang, items.tags,
              fetched_at, ${RANK_SIGNAL_COLUMNS}
       FROM items ${RANK_SIGNAL_JOIN}
       WHERE status = 'published' AND published_at >= ?`
    )
      .bind(since)
      .all<ReprocessItemRow>();
    const items = results ?? [];

    let scoredCount = 0;
    let translatedCount = 0;
    let tokens = 0;

    if (doScore && items.length > 0) {
      const rescored = await withLlmCallContext(operationId, () =>
        rescoreItems(env, items)
      );
      scoredCount = rescored.scored;
      tokens += rescored.tokens;
      // A rescore can reject a story, so the edition at the edge is stale.
      if (scoredCount > 0) await contentChanged(env, { bump: true });
    }

    if (doTranslate && items.length > 0) {
      const translateResults = await withLlmCallContext(operationId, () =>
        translateItems(
          env,
          items.map((row, i) => ({
            i,
            title: row.title,
            summary: row.summary ?? undefined,
            sourceLang: row.source_lang === "vi" ? "vi" : "en",
          }))
        )
      );

      const statements: D1PreparedStatement[] = [];
      for (const result of translateResults) {
        const row = items[result.i];
        if (!row || !result.title) continue;
        tokens += result.tokens;
        translatedCount++;
        statements.push(
          ...prepareLoggedTranslationUpsert(env.DB, {
            id: row.id,
            lang: "vi",
            sourceLang: row.source_lang === "vi" ? "vi" : "en",
            targetLang: "vi",
            title: result.title,
            summary: result.summary,
            reason: "admin",
          })
        );
      }
      if (statements.length > 0) await env.DB.batch(statements);
    }

    await writeAudit(
      env,
      "reprocess.today",
      `processed=${items.length} scored=${scoredCount} translated=${translatedCount}`,
      actor
    );
    return {
      processed: items.length,
      scored: scoredCount,
      translated: translatedCount,
      tokens,
    };
  } finally {
    // Fire-and-forget `llm_calls` inserts must land before the request
    // context ends, otherwise the reprocess telemetry is lost.
    await flushLlmCallWrites();
    reprocessInFlight = false;
  }
}
