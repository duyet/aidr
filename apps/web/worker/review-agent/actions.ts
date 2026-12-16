/**
 * Runs and fixes of the review agent (ALGORITHM.md "Review agent"). Every
 * agent write goes through here: propose stores a row, apply changes content
 * only for a kind in CLAUDE_AGENT_AUTO_APPLY, in a run started in apply mode,
 * under the daily cap, and only while the content still equals "before".
 * Undo writes "before" back only while the content still equals "after".
 */
import { contentChanged } from "../../src/lib/edge-policy.js";
import { purgeStoryHtml } from "../../src/lib/global-html-cache.js";
import { type HandlerError, writeAudit } from "../admin/handlers/common.js";
import type { Env } from "../types.js";
import {
  autoApplyKinds,
  FIX_KINDS,
  type FixKind,
  isFixKind,
  type Slot,
  slotMatches,
  slotSwap,
} from "./fix-kinds.js";

/** Fixes applied in any 24 hours, undone ones included. */
export const AGENT_APPLY_DAILY_CAP = 10;
/** Fixes one run may store, rejected ones included. */
export const AGENT_RUN_PROPOSAL_CAP = 40;
const DAY_MS = 24 * 3600 * 1000;
const RUN_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const REASON_MAX = 500;
const REPORT_MAX = 8_000;

export function isAgentRunId(value: unknown): value is string {
  return typeof value === "string" && RUN_ID_RE.test(value);
}

interface RunRow {
  id: string;
  mode: "propose" | "apply";
  status: "running" | "done" | "failed";
}

async function readRun(env: Env, runId: string) {
  return env.DB.prepare("SELECT id, mode, status FROM agent_runs WHERE id = ?")
    .bind(runId)
    .first<RunRow>();
}

export async function agentRunMode(
  env: Env,
  runId: string
): Promise<RunRow["mode"] | null> {
  return (await readRun(env, runId))?.mode ?? null;
}

async function appliedSince(env: Env, since: number): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM agent_actions WHERE applied_at > ?"
  )
    .bind(since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function startAgentRun(
  env: Env,
  args: Record<string, unknown>,
  now = Date.now()
): Promise<Record<string, unknown> | HandlerError> {
  const { run_id: runId, day, mode, model } = args;
  if (!isAgentRunId(runId))
    return { error: "run_id: 1 to 64 of A-Z a-z 0-9 . _ -", status: 400 };
  if (typeof day !== "string" || !DAY_RE.test(day)) {
    return { error: "day: YYYY-MM-DD", status: 400 };
  }
  if (mode !== "propose" && mode !== "apply") {
    return { error: "mode: propose or apply", status: 400 };
  }
  const modelName = typeof model === "string" ? model.slice(0, 80) : null;
  await env.DB.prepare(
    `INSERT INTO agent_runs (id, day, mode, model, status, started_at)
     VALUES (?, ?, ?, ?, 'running', ?)
     ON CONFLICT(id) DO UPDATE SET
       day = excluded.day, mode = excluded.mode, model = excluded.model,
       status = 'running', attempts = agent_runs.attempts + 1,
       started_at = excluded.started_at, finished_at = NULL`
  )
    .bind(runId, day, mode, modelName, now)
    .run();
  return {
    run_id: runId,
    mode,
    auto_apply: mode === "apply" ? autoApplyKinds(env) : [],
    daily_cap: AGENT_APPLY_DAILY_CAP,
    applied_last_24h: await appliedSince(env, now - DAY_MS),
  };
}

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

export async function finishAgentRun(
  env: Env,
  args: Record<string, unknown>,
  now = Date.now()
): Promise<Record<string, unknown> | HandlerError> {
  const { run_id: runId, status } = args;
  if (!isAgentRunId(runId)) return { error: "run_id is required", status: 400 };
  if (status !== "done" && status !== "failed") {
    return { error: "status: done or failed", status: 400 };
  }
  const result = await env.DB.prepare(
    `UPDATE agent_runs SET status = ?, outcome = ?, report = ?, turns = ?,
       input_tokens = ?, output_tokens = ?, cost_usd = ?, finished_at = ?
     WHERE id = ?`
  )
    .bind(
      status,
      typeof args.outcome === "string" ? args.outcome.slice(0, 40) : null,
      typeof args.report === "string" ? args.report.slice(0, REPORT_MAX) : null,
      num(args.turns),
      num(args.input_tokens),
      num(args.output_tokens),
      num(args.cost_usd),
      now,
      runId
    )
    .run();
  if (result.meta.changes === 0) return { error: "run not found", status: 404 };
  const { results } = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n FROM agent_actions WHERE run_id = ? GROUP BY status"
  )
    .bind(runId)
    .all<{ status: string; n: number }>();
  const counts: Record<string, number> = {
    proposed: 0,
    applied: 0,
    undone: 0,
    rejected: 0,
  };
  for (const row of results ?? []) counts[row.status] = row.n;
  return { run_id: runId, status, actions: counts };
}

export async function proposeFix(
  env: Env,
  args: Record<string, unknown>,
  now = Date.now()
): Promise<Record<string, unknown> | HandlerError> {
  const { run_id: runId, kind, reason } = args;
  if (!isAgentRunId(runId)) return { error: "run_id is required", status: 400 };
  if (!isFixKind(kind)) {
    return {
      error: `kind: one of ${Object.keys(FIX_KINDS).join(", ")}`,
      status: 400,
    };
  }
  if (typeof reason !== "string" || !reason.trim()) {
    return { error: "reason is required", status: 400 };
  }
  const run = await readRun(env, runId);
  if (run?.status !== "running") {
    return { error: "run is not running", status: 409 };
  }
  const prepared = await FIX_KINDS[kind].prepare(env, args);
  if ("error" in prepared) return prepared;
  const stored = await env.DB.prepare(
    "SELECT COUNT(*) AS n, SUM(kind = ? AND target = ?) AS same FROM agent_actions WHERE run_id = ?"
  )
    .bind(kind, prepared.target, runId)
    .first<{ n: number; same: number | null }>();
  if ((stored?.n ?? 0) >= AGENT_RUN_PROPOSAL_CAP && !stored?.same) {
    return {
      error: `a run stores at most ${AGENT_RUN_PROPOSAL_CAP} fixes`,
      status: 429,
    };
  }
  const status = prepared.issues.length ? "rejected" : "proposed";
  const row = await env.DB.prepare(
    `INSERT INTO agent_actions
       (run_id, kind, target, lang, before, after, reason, issues, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(run_id, kind, target) DO UPDATE SET
       before = excluded.before, after = excluded.after, reason = excluded.reason,
       issues = excluded.issues, status = excluded.status, updated_at = excluded.updated_at
     WHERE agent_actions.status IN ('proposed', 'rejected')
     RETURNING id`
  )
    .bind(
      runId,
      kind,
      prepared.target,
      prepared.lang,
      prepared.before === null ? null : JSON.stringify(prepared.before),
      JSON.stringify(prepared.after),
      reason.trim().slice(0, REASON_MAX),
      prepared.issues.length ? JSON.stringify(prepared.issues) : null,
      status,
      now,
      now
    )
    .first<{ id: number }>();
  if (!row) {
    return { error: "this fix was already applied in this run", status: 409 };
  }
  if (status === "rejected") {
    return {
      error: `rejected (id ${row.id}): ${prepared.issues.join("; ")}`,
      status: 422,
    };
  }
  return { id: row.id, status, kind, target: prepared.target };
}

interface ActionRow {
  id: number;
  run_id: string;
  kind: string;
  target: string;
  before: string | null;
  after: string;
  status: string;
  mode: "propose" | "apply";
}

async function readAction(env: Env, id: unknown) {
  if (!Number.isInteger(id) || (id as number) < 1) return null;
  return env.DB.prepare(
    `SELECT a.id, a.run_id, a.kind, a.target, a.before, a.after, a.status, r.mode
     FROM agent_actions a JOIN agent_runs r ON r.id = a.run_id
     WHERE a.id = ?`
  )
    .bind(id)
    .first<ActionRow>();
}

function contentSlot(action: ActionRow): Slot | null {
  if (!isFixKind(action.kind)) return null;
  const spec = FIX_KINDS[action.kind];
  return spec.effect === "content" && "slot" in spec
    ? (spec.slot?.(action.target) ?? null)
    : null;
}

const parse = (json: string | null): Record<string, unknown> =>
  json ? (JSON.parse(json) as Record<string, unknown>) : {};

async function afterContentWrite(
  env: Env,
  slot: Slot,
  audit: string,
  actor: string
): Promise<void> {
  const itemId = String(slot.key.id ?? slot.key.item_id);
  await writeAudit(env, audit, itemId, actor);
  await purgeStoryHtml(env, [itemId]);
  await contentChanged(env, { bump: true });
}

export async function applyFix(
  env: Env,
  args: Record<string, unknown>,
  actor: string,
  now = Date.now()
): Promise<Record<string, unknown> | HandlerError> {
  const action = await readAction(env, args.id);
  if (!action) return { error: "fix not found", status: 404 };
  if (args.run_id !== undefined && args.run_id !== action.run_id) {
    return { error: "fix belongs to another run", status: 403 };
  }
  const slot = contentSlot(action);
  if (!slot)
    return {
      error: `${action.kind} is data and is never applied`,
      status: 400,
    };
  if (action.status !== "proposed") {
    return { error: `fix is ${action.status}`, status: 409 };
  }
  if (action.mode !== "apply") {
    return { error: "the run is propose-only", status: 403 };
  }
  if (!autoApplyKinds(env).includes(action.kind as FixKind)) {
    return {
      error: `${action.kind} is not in CLAUDE_AGENT_AUTO_APPLY`,
      status: 403,
    };
  }
  const before = parse(action.before);
  const after = parse(action.after);
  const matches = slotMatches(slot, before);
  const since = now - DAY_MS;
  const [claim] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE agent_actions SET status = 'applied', applied_at = ?, updated_at = ?
       WHERE id = ? AND status = 'proposed'
         AND (SELECT COUNT(*) FROM agent_actions WHERE applied_at > ?) < ?
         AND ${matches.sql}`
    ).bind(now, now, action.id, since, AGENT_APPLY_DAILY_CAP, ...matches.args),
    (() => {
      const swap = slotSwap(slot, before, after, {
        sql: "EXISTS (SELECT 1 FROM agent_actions WHERE id = ? AND status = 'applied' AND applied_at = ?)",
        args: [action.id, now],
      });
      return env.DB.prepare(swap.sql).bind(...swap.args);
    })(),
  ]);
  if (claim.meta.changes === 0) {
    return (await appliedSince(env, since)) >= AGENT_APPLY_DAILY_CAP
      ? {
          error: `the daily cap of ${AGENT_APPLY_DAILY_CAP} applied fixes is used`,
          status: 429,
        }
      : {
          error: "the content changed since the fix was proposed",
          status: 409,
        };
  }
  await afterContentWrite(env, slot, "agent.apply", actor);
  return { id: action.id, status: "applied" };
}

export async function undoFix(
  env: Env,
  args: Record<string, unknown>,
  actor: string,
  now = Date.now()
): Promise<Record<string, unknown> | HandlerError> {
  const action = await readAction(env, args.id);
  if (!action) return { error: "fix not found", status: 404 };
  const slot = contentSlot(action);
  if (!slot || action.status !== "applied") {
    return { error: `fix is ${action.status}, not applied`, status: 409 };
  }
  const before = parse(action.before);
  const after = parse(action.after);
  const matches = slotMatches(slot, after);
  const [claim] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE agent_actions SET status = 'undone', undone_at = ?, updated_at = ?
       WHERE id = ? AND status = 'applied' AND ${matches.sql}`
    ).bind(now, now, action.id, ...matches.args),
    (() => {
      const swap = slotSwap(slot, after, before, {
        sql: "EXISTS (SELECT 1 FROM agent_actions WHERE id = ? AND status = 'undone' AND undone_at = ?)",
        args: [action.id, now],
      });
      return env.DB.prepare(swap.sql).bind(...swap.args);
    })(),
  ]);
  if (claim.meta.changes === 0) {
    return {
      error: "the content changed after the fix was applied; nothing restored",
      status: 409,
    };
  }
  await afterContentWrite(env, slot, "agent.undo", actor);
  return { id: action.id, status: "undone" };
}

export async function listAgentReview(env: Env, limitParam?: string | null) {
  const parsed = Number(limitParam);
  const limit =
    Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 60) : 14;
  const { results: runs } = await env.DB.prepare(
    `SELECT id, day, mode, model, status, attempts, outcome, report, turns,
            input_tokens, output_tokens, cost_usd, started_at, finished_at
     FROM agent_runs ORDER BY started_at DESC LIMIT ?`
  )
    .bind(limit)
    .all();
  const { results: actions } = await env.DB.prepare(
    `SELECT id, run_id, kind, target, lang, before, after, reason, issues, status,
            created_at, applied_at, undone_at
     FROM agent_actions
     WHERE run_id IN (SELECT id FROM agent_runs ORDER BY started_at DESC LIMIT ?)
     ORDER BY id DESC`
  )
    .bind(limit)
    .all();
  const now = new Date();
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const spent = await env.DB.prepare(
    `SELECT COALESCE(SUM(cost_usd), 0) AS cost
     FROM agent_runs WHERE started_at >= ?`
  )
    .bind(monthStart)
    .first<{ cost: number }>();
  return {
    runs: runs ?? [],
    actions: actions ?? [],
    daily_cap: AGENT_APPLY_DAILY_CAP,
    month_cost_usd: Number(spent?.cost ?? 0),
  };
}
