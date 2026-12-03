import { loadSystemSources } from "../../../src/lib/system-queries.js";
import {
  buildMissingTranslationQuery,
  buildUnscoredItemsQuery,
} from "../../backfill.js";
import {
  buildDiagnosticsReport,
  DIAGNOSTICS_ALERT_RUNS_SQL,
  DIAGNOSTICS_ALERT_WINDOW_MS,
  DIAGNOSTICS_RUNS_SQL,
  type DiagnosticsReport,
  type RunRow,
  STUCK_AGE_SEC,
  STUCK_SCAN_LIMIT,
  stuckQueueCountSql,
} from "../../diagnostics.js";
import {
  buildMissingEnSummaryQuery,
  EN_SUMMARY_NO_TEXT_COUNT_SQL,
} from "../../en-summary.js";
import {
  safeErrorCode,
  safeErrorStatus,
  sanitizeError,
  sanitizeRunStats,
} from "../../telemetry-safe.js";
import { fetchTraffic } from "../../traffic.js";
import type { Env } from "../../types.js";
import { SELECT_RECENT_WORKFLOW_RUNS_SQL } from "../../workflow-run.js";

function sanitizeAdminRunRow(
  row: Record<string, unknown>
): Record<string, unknown> {
  let stats = row.stats;
  try {
    const parsed = typeof stats === "string" ? JSON.parse(stats) : stats;
    stats =
      typeof parsed === "string"
        ? parsed
        : JSON.stringify(sanitizeRunStats(parsed));
  } catch {
    stats = "{}";
  }
  return {
    ...row,
    error: sanitizeError(row.error)?.message ?? null,
    stats,
  };
}

export async function getStatus(env: Env) {
  const { results: runs } = await env.DB.prepare(
    SELECT_RECENT_WORKFLOW_RUNS_SQL
  ).all();
  const { results: itemsByStatus } = await env.DB.prepare(
    "SELECT status, COUNT(*) as c FROM items GROUP BY status"
  ).all();
  const latestTldr = await env.DB.prepare(
    "SELECT date, created_at FROM tldr_snapshots ORDER BY date DESC LIMIT 1"
  ).first<{ date: string; created_at: number }>();
  let notifications: unknown[] = [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT channel, item_id, status, attempts, last_error, posted_at
       FROM notifications ORDER BY posted_at DESC LIMIT 20`
    ).all();
    notifications = (results ?? []).map((row) => {
      const record = row as Record<string, unknown>;
      return {
        ...record,
        last_error: sanitizeError(record.last_error)?.message ?? null,
      };
    });
  } catch {
    notifications = [];
  }
  return {
    runs: (runs ?? []).map((row) =>
      sanitizeAdminRunRow(row as Record<string, unknown>)
    ),
    itemsByStatus: itemsByStatus ?? [],
    telegram: {
      configured: Boolean(
        env.TELEGRAM_BOT_TOKEN &&
          (env.TELEGRAM_VI_CHAT_ID || env.TELEGRAM_CHAT_ID)
      ),
      englishConfigured: Boolean(
        env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_EN_CHAT_ID
      ),
    },
    latestTldr: latestTldr ?? null,
    notifications,
  };
}

async function countRows(env: Env, sql: string, ...binds: unknown[]) {
  const row = await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function getDiagnostics(env: Env): Promise<DiagnosticsReport> {
  const nowMs = Date.now();
  const stuckCutoff = Math.floor(nowMs / 1000) - STUCK_AGE_SEC;
  const [runs, alertRuns, sources, traffic, ...counts] = await Promise.all([
    env.DB.prepare(DIAGNOSTICS_RUNS_SQL).all<RunRow>(),
    env.DB.prepare(DIAGNOSTICS_ALERT_RUNS_SQL)
      .bind(Math.floor((nowMs - DIAGNOSTICS_ALERT_WINDOW_MS) / 1000))
      .all<RunRow>(),
    loadSystemSources(env.DB),
    fetchTraffic(env, nowMs),
    countRows(env, EN_SUMMARY_NO_TEXT_COUNT_SQL),
    ...[
      buildMissingEnSummaryQuery(STUCK_SCAN_LIMIT),
      buildMissingTranslationQuery(STUCK_SCAN_LIMIT),
      buildUnscoredItemsQuery(STUCK_SCAN_LIMIT),
    ].map((sql) => countRows(env, stuckQueueCountSql(sql), stuckCutoff)),
  ]);
  const [enSummaryNoText, enSummaryOver24h, translateOver24h, unscoredOver24h] =
    counts;
  return buildDiagnosticsReport({
    nowMs,
    runs: runs.results ?? [],
    alertRuns: alertRuns.results ?? [],
    sources,
    stuck: {
      enSummaryNoText,
      enSummaryOver24h,
      translateOver24h,
      unscoredOver24h,
    },
    traffic,
  });
}

export async function listNotifications(env: Env) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT channel, item_id, target, status, attempts, message_id, last_error, posted_at
       FROM notifications ORDER BY posted_at DESC LIMIT 50`
    ).all();
    return {
      notifications: (results ?? []).map((row) => {
        const record = row as Record<string, unknown>;
        return {
          ...record,
          last_error: sanitizeError(record.last_error)?.message ?? null,
        };
      }),
    };
  } catch {
    return { notifications: [] };
  }
}

export async function listAudit(env: Env) {
  try {
    const { results } = await env.DB.prepare(
      "SELECT ts, action, detail, actor FROM admin_audit ORDER BY ts DESC LIMIT 50"
    ).all();
    return { audit: results ?? [] };
  } catch {
    return { audit: [] };
  }
}

const DEFAULT_LLM_CALLS_LIMIT = 100;

const MAX_LLM_CALLS_LIMIT = 500;

function sanitizeAdminLlmCall(
  row: Record<string, unknown>
): Record<string, unknown> {
  const safe = sanitizeError(row.error);
  const { response_snippet: _responseSnippet, ...rest } = row;
  const sanitized: Record<string, unknown> = {
    ...rest,
    error: safe?.message ?? null,
    error_code:
      row.error_code != null || safe
        ? safeErrorCode(row.error_code, safe?.code ?? "unknown_error")
        : null,
    error_status: safeErrorStatus(row.error_status ?? safe?.status),
  };
  if ("id" in row && "response_snippet" in row) {
    sanitized.response_snippet = null;
  }
  return sanitized;
}

export async function getLlmCalls(env: Env, limitParam?: string | null) {
  const parsed = limitParam ? Number(limitParam) : Number.NaN;
  const limit =
    Number.isFinite(parsed) && parsed > 0
      ? Math.min(Math.floor(parsed), MAX_LLM_CALLS_LIMIT)
      : DEFAULT_LLM_CALLS_LIMIT;
  let results: Record<string, unknown>[];
  try {
    const response = await env.DB.prepare(
      `SELECT ts, run_id, task, model, ok, tokens, duration_ms, prompt_chars,
              error, error_code, error_status, prompt_tokens,
              completion_tokens, cached_tokens
       FROM llm_calls ORDER BY ts DESC LIMIT ?`
    )
      .bind(limit)
      .all<Record<string, unknown>>();
    results = response.results ?? [];
  } catch {
    const response = await env.DB.prepare(
      `SELECT ts, task, model, ok, tokens, duration_ms, prompt_chars, error
       FROM llm_calls ORDER BY ts DESC LIMIT ?`
    )
      .bind(limit)
      .all<Record<string, unknown>>();
    results = response.results ?? [];
  }
  return { calls: results.map(sanitizeAdminLlmCall) };
}
