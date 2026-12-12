import { contentChanged } from "../../../src/lib/edge-policy.js";
import { purgeStoryHtml } from "../../../src/lib/global-html-cache.js";
import type { Env } from "../../types.js";
import { applyUnmerge, type BatchResult } from "../../unmerge/apply.js";
import {
  CHECK_DEFAULT_CALLS,
  CHECK_MAX_CALLS,
  type CheckRunResult,
} from "../../unmerge/check.js";
import { runDanglingCheck } from "../../unmerge/check-run.js";
import {
  d1Select,
  loadDanglingSnapshot,
  loadUnmergeSnapshot,
} from "../../unmerge/load.js";
import {
  parseDanglingDecisions,
  parseUnmergePairs,
  planDanglingUnmerge,
  planUnmerge,
  type UnmergePlan,
  unknownDecisionIds,
} from "../../unmerge/plan.js";
import { countUnmerge, type UnmergeCounts } from "../../unmerge/report.js";
import {
  applyUndo,
  loadUndo,
  parseBatchId,
  parseUndoCanonicalIds,
  planUndo,
  scopeUndoRecords,
  type UndoPlan,
} from "../../unmerge/undo.js";
import { type HandlerError, operationRunId, writeAudit } from "./common.js";

export interface UnmergeResult {
  dryRun: boolean;
  counts: UnmergeCounts;
  applied?: BatchResult;
  plan: UnmergePlan;
}

/**
 * Reverses wrong cluster merges (#733). Body `{ pairs, dryRun? }`, each pair
 * `{ canonicalId, mergedId, group? }`, or `{ dangling: true, decisions?,
 * dryRun? }` to restore every merged row whose canonical id names no item
 * (#791); each decision is `{ mergedId, sameAs | distinctFrom }`. A dry
 * run (the default) returns the plan and writes nothing. Sends nothing
 * either way. See ALGORITHM.md, "Unmerge".
 */
export async function unmergeItems(
  env: Env,
  input: {
    pairs?: unknown;
    dangling?: unknown;
    decisions?: unknown;
    dryRun?: unknown;
  },
  actor: string | null
): Promise<UnmergeResult | HandlerError> {
  if (input.dryRun !== undefined && typeof input.dryRun !== "boolean") {
    return { error: "dryRun must be a boolean", status: 400 };
  }
  let plan: UnmergePlan;
  if (input.dangling !== undefined) {
    if (input.dangling !== true || input.pairs !== undefined) {
      return {
        error: "dangling must be true and comes without pairs",
        status: 400,
      };
    }
    const parsed = parseDanglingDecisions(input.decisions);
    if ("error" in parsed) return { error: parsed.error, status: 400 };
    const snapshot = await loadDanglingSnapshot(
      d1Select(env.DB),
      parsed.decisions
    );
    const unknown = unknownDecisionIds(parsed.decisions, snapshot);
    if (unknown.length > 0) {
      return {
        error: `decisions name no item: ${unknown.join(", ")}`,
        status: 400,
      };
    }
    plan = planDanglingUnmerge(snapshot, Date.now(), parsed.decisions);
  } else if (input.decisions !== undefined) {
    return {
      error: "decisions come with dangling; a pair carries its own",
      status: 400,
    };
  } else {
    const parsed = parseUnmergePairs(input.pairs);
    if ("error" in parsed) return { error: parsed.error, status: 400 };
    const snapshot = await loadUnmergeSnapshot(d1Select(env.DB), parsed.pairs);
    plan = planUnmerge(parsed.pairs, snapshot, Date.now());
  }
  const counts = countUnmerge(plan);
  if (input.dryRun !== false) return { dryRun: true, counts, plan };
  const applied = await applyUnmerge(env.DB, plan);
  await writeAudit(env, "unmerge.apply", `batch=${applied.batchId}`, actor);
  // Canonical pages lose sources and summary text; drop their R2 copies.
  await purgeStoryHtml(
    env,
    plan.canonicals.map(({ canonicalId }) => canonicalId)
  );
  await contentChanged(env, { bump: true });
  return { dryRun: false, counts, applied, plan };
}

/**
 * The model same-story check for `unmerge --dangling` (#797). Body
 * `{ confirmLlm: true, decisions?, maxCalls? }`. Calls the production model
 * chain for the stories the dangling plan would publish that have no stored
 * verdict, at most `maxCalls` calls (default 3, at most 10), and writes
 * only `unmerge_checks`. Attempts are logged under an `unmerge-check-…`
 * operation id. See ALGORITHM.md, "Dangling merges".
 */
export async function checkDanglingUnmerge(
  env: Env,
  input: { confirmLlm?: unknown; decisions?: unknown; maxCalls?: unknown }
): Promise<CheckRunResult | HandlerError> {
  if (input.confirmLlm !== true) {
    return {
      error: "confirmLlm must be true: this calls the production model",
      status: 400,
    };
  }
  const maxCalls = input.maxCalls ?? CHECK_DEFAULT_CALLS;
  if (
    typeof maxCalls !== "number" ||
    !Number.isInteger(maxCalls) ||
    maxCalls < 1 ||
    maxCalls > CHECK_MAX_CALLS
  ) {
    return {
      error: `maxCalls must be an integer from 1 to ${CHECK_MAX_CALLS}`,
      status: 400,
    };
  }
  const parsed = parseDanglingDecisions(input.decisions);
  if ("error" in parsed) return { error: parsed.error, status: 400 };
  const snapshot = await loadDanglingSnapshot(
    d1Select(env.DB),
    parsed.decisions
  );
  const unknown = unknownDecisionIds(parsed.decisions, snapshot);
  if (unknown.length > 0) {
    return {
      error: `decisions name no item: ${unknown.join(", ")}`,
      status: 400,
    };
  }
  return runDanglingCheck(env, {
    snapshot,
    decisions: parsed.decisions,
    maxCalls,
    operationId: operationRunId("unmerge-check"),
  });
}

export interface UndoUnmergeResult {
  dryRun: boolean;
  plan: UndoPlan;
  applied?: BatchResult;
}

/**
 * Reverses one unmerge apply from its `admin_audit` rows. Body
 * `{ batchId, canonicalIds?, dryRun? }`, where `batchId` is the apply's
 * `applied.batchId`; `canonicalIds` limits the undo to those canonicals'
 * change sets. A dry run (the default) returns the plan and writes nothing.
 * A canonical is written back only while every row it touched still holds
 * what the apply wrote. See ALGORITHM.md, "Unmerge".
 */
export async function undoUnmerge(
  env: Env,
  input: { batchId?: unknown; canonicalIds?: unknown; dryRun?: unknown },
  actor: string | null
): Promise<UndoUnmergeResult | HandlerError> {
  const batchId = parseBatchId(input.batchId);
  if (batchId === null) {
    return { error: "batchId must be a positive integer", status: 400 };
  }
  if (input.dryRun !== undefined && typeof input.dryRun !== "boolean") {
    return { error: "dryRun must be a boolean", status: 400 };
  }
  const scope = parseUndoCanonicalIds(input.canonicalIds);
  if ("error" in scope) return { error: scope.error, status: 400 };
  const { records, state } = await loadUndo(d1Select(env.DB), batchId);
  if (records.length === 0) {
    return { error: `no unmerge audit rows for batch ${batchId}`, status: 404 };
  }
  const scoped = scopeUndoRecords(records, scope.canonicalIds);
  if ("error" in scoped) return { error: scoped.error, status: 400 };
  const plan = planUndo(batchId, scoped.records, state);
  if (input.dryRun !== false) return { dryRun: true, plan };
  const applied = await applyUndo(env.DB, plan, Date.now());
  await writeAudit(env, "unmerge.undo", `batch=${batchId}`, actor);
  return { dryRun: false, plan, applied };
}
