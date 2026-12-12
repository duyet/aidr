/**
 * `GET /api/admin/diagnostics` (MCP `get_diagnostics`, `agent diagnose`):
 * one small report a local agent reads to tell why the site is slow or
 * quiet. Pure assembly lives here; `getDiagnostics` in
 * `worker/admin/handlers/status.ts` does the reads.
 *
 * Run errors and step notes pass through the same sanitizers as
 * `/api/admin/status`, so the report exposes no more than it does.
 */

import { hasFailedStep, RUN_FRESH_SEC } from "../src/lib/run-health.js";
import type { SourceHealthView } from "../src/lib/system-queries.js";
import { MARKER_PREFIXES, parsePriorRun } from "./health.js";
import { INGEST_MIN_INTERVAL_MS } from "./ingest-schedule.js";
import { sanitizeRunError, sanitizeRunStatsJson } from "./telemetry-safe.js";
import {
  type TrafficReport,
  type TrafficVerdict,
  trafficVerdict,
} from "./traffic.js";
import {
  NOT_DRY_RUN_SQL,
  WORKFLOW_RUN_STARTED_AT_ORDER_SQL,
} from "./workflow-run.js";

const MINUTE_MS = 60 * 1000;
const DIAGNOSTICS_RUNS = 10;
export const DIAGNOSTICS_ALERT_WINDOW_MS = 48 * 3600 * 1000;
const OPEN_ALERT_MS = 24 * 3600 * 1000;
export const STUCK_SCAN_LIMIT = 1000;
export const STUCK_AGE_SEC = 24 * 3600;

type IngestVerdict = "fresh" | "late" | "stuck" | "none";
type LastRunVerdict = "ok" | "degraded" | "failed" | "none";

interface DiagnosticsRun {
  id: string;
  startedAt: string | null;
  finishedAt: string | null;
  itemsFetched: number | null;
  itemsNew: number | null;
  error: string | null;
  failedSteps: string[];
}

interface DiagnosticsAlert {
  runId: string;
  at: string | null;
  keys: string[];
}

interface StuckCounts {
  enSummaryNoText: number;
  enSummaryOver24h: number;
  translateOver24h: number;
  unscoredOver24h: number;
}

interface DiagnosticsSources {
  stale: string[];
  failing: string[];
  streaks: {
    id: string;
    emptyRuns: number;
    staleAfterRuns: number;
    failedRuns: number;
  }[];
}

export interface DiagnosticsReport {
  generatedAt: string;
  verdicts: {
    ingest: IngestVerdict;
    lastRun: LastRunVerdict;
    traffic: TrafficVerdict;
    stuckRows: number;
    openAlerts: string[];
  };
  ingest: {
    newestFinishedAgeMin: number | null;
    stuckRun: { id: string; startedAt: string; ageMin: number } | null;
  };
  runs: DiagnosticsRun[];
  alerts: DiagnosticsAlert[];
  sources: DiagnosticsSources;
  stuck: StuckCounts;
  traffic: TrafficReport;
}

export interface RunRow {
  id: string;
  started_at: unknown;
  finished_at: unknown;
  items_fetched: number | null;
  items_new: number | null;
  error: unknown;
  stats: unknown;
}

export const DIAGNOSTICS_RUNS_SQL = `SELECT id, started_at, finished_at, items_fetched, items_new, error, stats
  FROM workflow_runs WHERE ${NOT_DRY_RUN_SQL}
  ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC LIMIT ${DIAGNOSTICS_RUNS}`;

export const DIAGNOSTICS_ALERT_RUNS_SQL = `SELECT id, started_at, finished_at, NULL AS items_fetched, NULL AS items_new, NULL AS error,
    CASE WHEN json_valid(stats) THEN json_object('alerts', json_extract(stats, '$.alerts')) END AS stats
  FROM workflow_runs
  WHERE ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} >= ? AND ${NOT_DRY_RUN_SQL}
  ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC`;

export function stuckQueueCountSql(queueSql: string): string {
  return `SELECT COUNT(*) AS n FROM (${queueSql}) q
          JOIN items stuck ON stuck.id = q.id WHERE stuck.fetched_at < ?`;
}

function iso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

function epochMs(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value > 1e12 ? value : value * 1000;
}

interface ParsedRun extends DiagnosticsRun {
  startedAtMs: number | null;
  finishedAtMs: number | null;
  alertKeys: string[];
}

function parseRun(row: RunRow): ParsedRun {
  const stats =
    typeof row.stats === "string" ? sanitizeRunStatsJson(row.stats) : "{}";
  const run = parsePriorRun({ started_at: row.started_at, stats });
  const finishedAtMs = run.steps.some((s) => s.name === "close-run")
    ? epochMs(row.finished_at)
    : null;
  return {
    id: row.id,
    startedAtMs: run.startedAtMs,
    startedAt: iso(run.startedAtMs),
    finishedAtMs,
    finishedAt: iso(finishedAtMs),
    itemsFetched: row.items_fetched,
    itemsNew: row.items_new,
    error: sanitizeRunError(row.error),
    failedSteps: run.steps
      .filter((s) => hasFailedStep({ steps: [s] }))
      .map((s) => `${s.name}: ${s.action}${s.reason ? ` (${s.reason})` : ""}`),
    alertKeys: run.alerts.filter(
      (key) => !MARKER_PREFIXES.some((prefix) => key.startsWith(prefix))
    ),
  };
}

function sourceSection(source: {
  health: Record<string, SourceHealthView>;
  stale: string[];
  failing: string[];
}): DiagnosticsSources {
  const streaks = Object.entries(source.health)
    .flatMap(([id, h]) =>
      h.observed &&
      h.skipReason !== "disabled" &&
      (h.emptyRuns > 0 || h.failedRuns > 0)
        ? [
            {
              id,
              emptyRuns: h.emptyRuns,
              staleAfterRuns: h.staleAfterRuns,
              failedRuns: h.failedRuns,
            },
          ]
        : []
    )
    .sort((a, b) => b.emptyRuns - a.emptyRuns || b.failedRuns - a.failedRuns);
  return { stale: source.stale, failing: source.failing, streaks };
}

export function buildDiagnosticsReport(input: {
  nowMs: number;
  runs: RunRow[];
  alertRuns: RunRow[];
  sources: {
    health: Record<string, SourceHealthView>;
    stale: string[];
    failing: string[];
  };
  stuck: StuckCounts;
  traffic: TrafficReport;
}): DiagnosticsReport {
  const { nowMs } = input;
  const runs = input.runs.map(parseRun);
  const newest = runs[0];
  const newestFinished = runs.find((r) => r.finishedAtMs !== null);
  const ageMin = (ms: number | null) =>
    ms === null ? null : Math.floor((nowMs - ms) / MINUTE_MS);
  const stuckRun =
    newest &&
    newest.finishedAtMs === null &&
    newest.startedAtMs !== null &&
    nowMs - newest.startedAtMs > INGEST_MIN_INTERVAL_MS
      ? {
          id: newest.id,
          startedAt: newest.startedAt ?? "",
          ageMin: ageMin(newest.startedAtMs) ?? 0,
        }
      : null;
  const newestFinishedAgeMin = ageMin(newestFinished?.finishedAtMs ?? null);

  const alertRuns = input.alertRuns.map(parseRun);
  const openAlerts = [
    ...new Set(
      alertRuns
        .filter(
          (r) => r.startedAtMs !== null && nowMs - r.startedAtMs < OPEN_ALERT_MS
        )
        .flatMap((r) => r.alertKeys)
    ),
  ].sort();

  const ingest: IngestVerdict = stuckRun
    ? "stuck"
    : newestFinishedAgeMin === null
      ? "none"
      : newestFinishedAgeMin * 60 <= RUN_FRESH_SEC
        ? "fresh"
        : "late";
  const lastRun: LastRunVerdict = !newestFinished
    ? "none"
    : newestFinished.error
      ? "failed"
      : newestFinished.failedSteps.length > 0
        ? "degraded"
        : "ok";

  return {
    generatedAt: new Date(nowMs).toISOString(),
    verdicts: {
      ingest,
      lastRun,
      traffic: trafficVerdict(input.traffic),
      stuckRows:
        input.stuck.enSummaryOver24h +
        input.stuck.translateOver24h +
        input.stuck.unscoredOver24h,
      openAlerts,
    },
    ingest: { newestFinishedAgeMin, stuckRun },
    runs: runs.map(
      ({ startedAtMs: _s, finishedAtMs: _f, alertKeys: _a, ...run }) => run
    ),
    alerts: alertRuns
      .filter((r) => r.alertKeys.length > 0)
      .map((r) => ({ runId: r.id, at: r.startedAt, keys: r.alertKeys })),
    sources: sourceSection(input.sources),
    stuck: input.stuck,
    traffic: input.traffic,
  };
}
