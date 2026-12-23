import {
  IMAGE_COVERAGE_SQL,
  type ImageCoverageRow,
} from "../../worker/image-coverage.js";
import { LLM_CALL_RETENTION_DAYS } from "../../worker/llm-call-log.js";
import {
  FETCH_FAILED_ALERT_RUNS,
  staleAfterRunsFor,
} from "../../worker/sources/catalog.js";
import {
  safeErrorCode,
  safeErrorStatus,
  sanitizeError,
  sanitizeRunStats,
  sanitizeText,
} from "../../worker/telemetry-safe.js";
import { WORKFLOW_RUN_STARTED_AT_ORDER_SQL } from "../../worker/workflow-run.js";
import type { DbReader } from "./db";
import { runItemWindow } from "./run-items";

const JEV_DEFAULT_MODEL = "typesafe/jev";

export interface RunStepInfo {
  name: string;
  action: string;
  reason?: string;
}

export type SourceSkipReason =
  | "fetch_failed"
  | "blocked"
  | "parse_failed"
  | "empty"
  | "all_rejected_below_relevance"
  | "disabled";

export const SOURCE_SKIP_REASONS: readonly SourceSkipReason[] = [
  "fetch_failed",
  "blocked",
  "parse_failed",
  "empty",
  "all_rejected_below_relevance",
  "disabled",
];

export interface RunSourceHealth {
  fetched: number;
  scored: number;
  accepted: number;
  rejected: number;
  merged: number;
  skipReason: SourceSkipReason | "";
  emptyRuns: number;
  failedRuns: number;
}

export interface UnknownSourceHealth extends RunSourceHealth {
  observed: false;
}

export interface ObservedSourceHealth extends RunSourceHealth {
  observed: true;
  stale: boolean;
  staleAfterRuns: number;
  failing: boolean;
  failAfterRuns: number;
}

export type SourceHealthView = ObservedSourceHealth | UnknownSourceHealth;

function finiteCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function parseRunSourceHealth(value: unknown): RunSourceHealth | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const reason =
    typeof raw.skipReason === "string" &&
    (SOURCE_SKIP_REASONS as readonly string[]).includes(raw.skipReason)
      ? (raw.skipReason as SourceSkipReason)
      : "";
  return {
    fetched: finiteCount(raw.fetched),
    scored: finiteCount(raw.scored),
    accepted: finiteCount(raw.accepted),
    rejected: finiteCount(raw.rejected),
    merged: finiteCount(raw.merged),
    skipReason: reason,
    emptyRuns: finiteCount(raw.emptyRuns),
    failedRuns: finiteCount(raw.failedRuns),
  };
}

export interface WorkflowRunStats {
  bySource?: Record<string, number>;
  sourceHealth?: Record<string, RunSourceHealth>;
  steps?: RunStepInfo[];
  new?: number;
  merged?: number;
  rejected?: number;
  published?: number;
  tokens?: number;
  backfilledSummaries?: number;
  backfilledTranslations?: number;
  qaRated?: number;
  qaAdjusted?: number;
  suggestionsReviewed?: number;
  submissionsReviewed?: number;
  tldrGenerated?: number;
  emailsSent?: number;
  notified?: Record<string, number>;
  notifyReason?: Record<string, unknown>;
  mode?: "dry-run";
  selectedSteps?: string[];
  tldrPreview?: { bullets: number; en: string[]; vi: string[] };
}

export interface WorkflowRunRow {
  id: string;
  started_at: number | null;
  finished_at: number | null;
  items_fetched: number | null;
  items_new: number | null;
  error: string | null;
  stats: WorkflowRunStats | null;
  llm?: RunLlmSummary;
}

export interface LlmCallRow {
  ts: number;
  runId: string | null;
  task: string;
  model: string;
  ok: boolean;
  tokens: number;
  durationMs: number;
  promptChars: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  cachedTokens: number | null;
  error: string | null;
  errorCode: string | null;
  errorStatus: number | null;
  route?: string[];
  provider?: string | null;
  callId?: string | null;
  costUsd?: number | null;
  requestId?: string | null;
}

export interface RunLlmSummary {
  calls: number;
  failures: number;
  tokens: number;
  cachedTokens: number | null;
  durationMs: number;
  models: string[];
  attempts: LlmCallRow[];
  truncated?: boolean;
}

function parseSourceConfig(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string" || !raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
}

function parseRunStats(raw: unknown): WorkflowRunStats | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return sanitizeRunStats(parsed) as WorkflowRunStats;
    }
    return null;
  } catch {
    return null;
  }
}

export const DATA_WINDOW_DAYS = 30;

export const LLM_WINDOW_DAYS = Math.min(
  DATA_WINDOW_DAYS,
  LLM_CALL_RETENTION_DAYS
);

export interface ItemsIngestDay {
  date: string;
  fetched: number;
  added: number;
}

export interface DayCount {
  date: string;
  count: number;
}

export interface LlmDayTaskCount {
  date: string;
  task: string;
  calls: number;
  failures: number;
  tokens: number;
}

export interface LlmDayModelCount {
  date: string;
  model: string;
  calls: number;
  failures: number;
  tokens: number;
}

export interface NamedCount {
  name: string;
  count: number;
}

export interface IngestSourceRow {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
  itemCount: number;
  lastItemAt: number | null;
  config: Record<string, unknown>;
}

export interface SystemStats {
  totals: {
    items: number;
    translations: number;
    tldrSnapshots: number;
    subscribers: number;
    sources: number;
    itemSourcesRows: number;
    viTitles: number;
    viSummaries: number;
    contentEdits: number;
  };
  databaseBytes: number | null;
  itemsByStatus: NamedCount[];
  itemsBySource: NamedCount[];
  itemsByCategory: NamedCount[];
  itemsPerDay: DayCount[];
  tokens: {
    total: number;
    avgPerItem: number;
    perDay: DayCount[];
  };
  runs: WorkflowRunRow[];
  runsToday: number;
  lastRun: WorkflowRunRow | null;
  latestTldrDate: string | null;
  models: ModelChains;
  llmCallsPerDay: LlmDayTaskCount[];
  ingestSources: IngestSourceRow[];
}

function normalizeTs(v: number | null): number | null {
  if (v == null) return null;
  return v > 1e12 ? Math.floor(v / 1000) : v;
}

function normalizeRunRow(
  row: Omit<WorkflowRunRow, "stats" | "llm"> & {
    stats?: string | null;
  }
): WorkflowRunRow {
  return {
    id: row.id,
    started_at: normalizeTs(row.started_at),
    finished_at: normalizeTs(row.finished_at),
    items_fetched: row.items_fetched,
    items_new: row.items_new,
    error: sanitizeError(row.error)?.message ?? null,
    stats: parseRunStats(row.stats),
  };
}

function emptyLlmSummary(): RunLlmSummary {
  return {
    calls: 0,
    failures: 0,
    tokens: 0,
    cachedTokens: null,
    durationMs: 0,
    models: [],
    attempts: [],
  };
}

function summarizeAttempts(
  attempts: LlmCallRow[],
  includeAttempts = true
): RunLlmSummary {
  const summary = emptyLlmSummary();
  const seenModels = new Set<string>();
  let cachedKnown = false;
  for (const call of attempts) {
    summary.calls += 1;
    if (!call.ok) summary.failures += 1;
    summary.tokens += call.tokens;
    if (call.cachedTokens != null) {
      cachedKnown = true;
      summary.cachedTokens = (summary.cachedTokens ?? 0) + call.cachedTokens;
    }
    summary.durationMs += call.durationMs;
    if (!seenModels.has(call.model)) {
      seenModels.add(call.model);
      summary.models.push(call.model);
    }
  }
  if (!cachedKnown) summary.cachedTokens = null;
  summary.attempts = includeAttempts ? attempts : [];
  return summary;
}

export function attachLlmCallsToRuns(
  runs: WorkflowRunRow[],
  calls: LlmCallRow[],
  opts: { includeAttempts?: boolean; truncated?: boolean } = {}
): WorkflowRunRow[] {
  if (runs.length === 0) return runs;
  const buckets = new Map<string, LlmCallRow[]>();
  for (const run of runs) buckets.set(run.id, []);

  for (const call of calls) {
    if (!call.runId) continue;
    buckets.get(call.runId)?.push(call);
  }

  return runs.map((run) => {
    const attempts = (buckets.get(run.id) ?? []).sort((a, b) => a.ts - b.ts);
    if (attempts.length === 0) return run;
    const summary = summarizeAttempts(attempts, opts.includeAttempts ?? true);
    if (opts.truncated) summary.truncated = true;
    return { ...run, llm: summary };
  });
}

export interface ModelChains {
  scoring: string[];
  translation: string[];
  tldr: string[];
  decisions: string[];
}

function splitModelChain(chain: string | undefined): string[] {
  return (chain ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
}

function jevThenChat(jev: string[], chat: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of [...jev, ...chat]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function getModelChains(env: {
  ANYROUTER_MODEL?: string;
  ANYROUTER_TRANSLATE_MODEL?: string;
  ANYROUTER_TLDR_MODEL?: string;
  ANYROUTER_JEV_MODEL?: string;
  ANYROUTER_DECISION_MODEL?: string;
}): ModelChains {
  const chat = splitModelChain(env.ANYROUTER_MODEL);
  const translation = splitModelChain(env.ANYROUTER_TRANSLATE_MODEL);
  const tldr = splitModelChain(env.ANYROUTER_TLDR_MODEL);
  const configuredJev = splitModelChain(env.ANYROUTER_JEV_MODEL);
  const jev = configuredJev.length ? configuredJev : [JEV_DEFAULT_MODEL];
  return {
    scoring: jevThenChat(
      [...splitModelChain(env.ANYROUTER_DECISION_MODEL).slice(0, 1), ...jev],
      chat
    ),
    translation: translation.length ? translation : chat,
    tldr: tldr.length ? tldr : chat,
    decisions: jevThenChat(jev, chat),
  };
}

const TOP_GROUPS = 10;

const SQL = {
  // One pass over a table answers every total: D1 bills each row of each pass.
  itemTotals: `SELECT COUNT(*) AS items, SUM(llm_tokens) AS tokens,
           AVG(CASE WHEN llm_tokens > 0 THEN llm_tokens END) AS avg_tokens
    FROM items`,
  translationTotals: `SELECT COUNT(*) AS translations,
           COUNT(CASE WHEN lang = 'vi' AND TRIM(title) != '' THEN 1 END) AS vi_titles,
           COUNT(CASE WHEN lang = 'vi' AND TRIM(summary) != '' THEN 1 END) AS vi_summaries
    FROM translations`,
  contentEdits: "SELECT COUNT(*) AS c FROM item_content_log",
  tldrCount: "SELECT COUNT(*) AS c FROM tldr_snapshots",
  subscribersCount: "SELECT COUNT(*) AS c FROM subscribers",
  sourcesCount: "SELECT COUNT(*) AS c FROM sources",
  itemSourcesCount: "SELECT COUNT(*) AS c FROM item_sources",
  itemGroups: `SELECT status, source_id, COALESCE(category, 'uncategorized') AS category,
           COUNT(*) AS count
    FROM items GROUP BY 1, 2, 3`,
  bySource:
    "SELECT source_id AS name, COUNT(*) AS count FROM items GROUP BY source_id ORDER BY count DESC LIMIT 10",
  itemsPerDay: `SELECT date(published_at, 'unixepoch') AS date, COUNT(*) AS count
    FROM items
    WHERE status = 'published' AND published_at >= unixepoch('now', '-${DATA_WINDOW_DAYS} days')
    GROUP BY date ORDER BY date ASC`,
  itemsIngestPerDay: `SELECT date(fetched_at, 'unixepoch') AS date,
           COUNT(*) AS fetched,
           SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) AS added
    FROM items
    WHERE fetched_at >= unixepoch('now', '-${DATA_WINDOW_DAYS} days')
    GROUP BY date ORDER BY date ASC`,
  latestTldr: "SELECT date FROM tldr_snapshots ORDER BY date DESC LIMIT 1",
  tokenPerDay: `SELECT date(fetched_at, 'unixepoch') AS date, SUM(llm_tokens) AS count
    FROM items
    WHERE fetched_at >= unixepoch('now', '-${DATA_WINDOW_DAYS} days')
    GROUP BY date ORDER BY date ASC`,
  ingestSources: `SELECT s.id, s.name, s.type, s.config, s.enabled,
           COUNT(i.id) AS item_count,
           MAX(i.published_at) AS last_item_at
    FROM sources s
    LEFT JOIN items i ON i.source_id = s.id
    GROUP BY s.id
    ORDER BY s.enabled DESC, item_count DESC, s.name`,
  llmCallsPerDay: `SELECT date(ts / 1000, 'unixepoch') AS date,
           task,
           COUNT(*) AS calls,
           SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failures,
           SUM(COALESCE(tokens, 0)) AS tokens
    FROM llm_calls
    WHERE ts >= (unixepoch('now') - ${LLM_WINDOW_DAYS} * 86400) * 1000
    GROUP BY date, task
    ORDER BY date ASC, task ASC`,
  llmTokensByModel: `SELECT date(ts / 1000, 'unixepoch') AS date,
           model,
           COUNT(*) AS calls,
           SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failures,
           SUM(COALESCE(tokens, 0)) AS tokens
    FROM llm_calls
    WHERE ts >= (unixepoch('now') - ${LLM_WINDOW_DAYS} * 86400) * 1000
    GROUP BY date, model
    ORDER BY date ASC, model ASC`,
} as const;

function runsSelectSql(limit: number): string {
  return `SELECT id, started_at, finished_at, items_fetched, items_new, error, stats FROM workflow_runs ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC LIMIT ${limit}`;
}

function firstRow<T>(res: { results?: unknown[] } | undefined): T | null {
  return ((res?.results ?? [])[0] as T) ?? null;
}

function resultRows<T>(res: { results?: unknown[] } | undefined): T[] {
  return (res?.results ?? []) as T[];
}

function mapSourceRow(row: {
  id: string;
  name: string;
  type: string;
  config: string | null;
  enabled: number;
  item_count: number;
  last_item_at?: number | null;
}): IngestSourceRow {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    enabled: Number(row.enabled) !== 0,
    itemCount: Number(row.item_count) || 0,
    lastItemAt:
      typeof row.last_item_at === "number" &&
      Number.isFinite(row.last_item_at) &&
      row.last_item_at > 0
        ? row.last_item_at
        : null,
    config: parseSourceConfig(row.config),
  };
}

type RunDbRow = Omit<WorkflowRunRow, "stats" | "llm"> & {
  stats?: string | null;
};

function countRunsToday(runs: WorkflowRunRow[]): number {
  const todayStr = new Date().toISOString().slice(0, 10);
  return runs.filter(
    (r) =>
      r.started_at &&
      new Date(r.started_at * 1000).toISOString().slice(0, 10) === todayStr
  ).length;
}

async function loadDatabaseBytes(db: DbReader): Promise<number | null> {
  try {
    const result = await db.prepare("SELECT 1 AS ok").all();
    const bytes = result.meta?.size_after;
    return typeof bytes === "number" && Number.isFinite(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

interface ItemGroupRow {
  status: string;
  source_id: string;
  category: string;
  count: number;
}

/** Counts per value, most first, ties by name. */
export function countGroups(
  rows: readonly ItemGroupRow[],
  key: "status" | "source_id" | "category",
  limit = Number.POSITIVE_INFINITY
): NamedCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row[key], (counts.get(row[key]) ?? 0) + row.count);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
    .slice(0, limit);
}

interface TableTotals {
  items: number;
  translations: number;
  viTitles: number;
  viSummaries: number;
  tokenTotal: number;
  tokenAvg: number;
}

function tableTotals(
  row: Record<string, { results?: unknown[] } | undefined>
): TableTotals {
  const items = firstRow<{
    items: number;
    tokens: number | null;
    avg_tokens: number | null;
  }>(row.itemTotals);
  const translations = firstRow<{
    translations: number;
    vi_titles: number;
    vi_summaries: number;
  }>(row.translationTotals);
  return {
    items: items?.items ?? 0,
    translations: translations?.translations ?? 0,
    viTitles: translations?.vi_titles ?? 0,
    viSummaries: translations?.vi_summaries ?? 0,
    tokenTotal: items?.tokens ?? 0,
    tokenAvg: Math.round(items?.avg_tokens ?? 0),
  };
}

type NamedStatement = [string, D1PreparedStatement];

async function batchNamed(
  db: DbReader,
  entries: readonly NamedStatement[]
): Promise<Record<string, { results?: unknown[] } | undefined>> {
  const rows = await db.batch(entries.map(([, statement]) => statement));
  const out: Record<string, { results?: unknown[] } | undefined> = {};
  for (let i = 0; i < entries.length; i++) {
    const name = entries[i]?.[0];
    if (name) out[name] = rows[i];
  }
  return out;
}

async function loadLlmCallsPerDay(db: DbReader): Promise<LlmDayTaskCount[]> {
  const { results } = await db.prepare(SQL.llmCallsPerDay).all<{
    date: string;
    task: string;
    calls: number;
    failures: number;
    tokens: number | null;
  }>();
  return (results ?? []).map((r) => ({
    date: r.date,
    task: r.task,
    calls: r.calls,
    failures: r.failures,
    tokens: r.tokens ?? 0,
  }));
}

interface LlmCallDbRow {
  ts: number;
  run_id?: string | null;
  task: string;
  model: string;
  ok: number;
  tokens: number | null;
  duration_ms: number | null;
  prompt_chars: number | null;
  error: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  cached_tokens?: number | null;
  error_code?: string | null;
  error_status?: number | null;
  route?: string | null;
  provider?: string | null;
  call_id?: string | null;
  cost_usd?: number | null;
  request_id?: string | null;
}

const ROUTE_HOP_RE = /^[A-Za-z0-9@][A-Za-z0-9._:/@-]{0,119}$/;

export function parseLlmRoute(value: unknown): string[] {
  if (typeof value !== "string" || value.length > 1_000) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (hop): hop is string =>
          typeof hop === "string" && ROUTE_HOP_RE.test(hop)
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

function safeRunId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value) ? value : null;
}

function mapLlmCallRow(r: LlmCallDbRow): LlmCallRow {
  const safeError = sanitizeError(r.error);
  return {
    ts: r.ts,
    runId: safeRunId(r.run_id),
    task: sanitizeText(r.task, 80) ?? "other",
    model: sanitizeText(r.model, 160) ?? "unknown",
    ok: r.ok === 1,
    tokens: r.tokens ?? 0,
    durationMs: r.duration_ms ?? 0,
    promptChars: r.prompt_chars ?? null,
    promptTokens: r.prompt_tokens ?? null,
    completionTokens: r.completion_tokens ?? null,
    cachedTokens: r.cached_tokens ?? null,
    error: safeError?.message ?? null,
    errorCode:
      r.error_code != null || safeError
        ? safeErrorCode(r.error_code, safeError?.code ?? "unknown_error")
        : null,
    errorStatus: safeErrorStatus(r.error_status ?? safeError?.status),
    route: parseLlmRoute(r.route),
    provider:
      typeof r.provider === "string" && ROUTE_HOP_RE.test(r.provider)
        ? r.provider
        : null,
    callId:
      typeof r.call_id === "string" && /^[a-z0-9-]{1,36}$/.test(r.call_id)
        ? r.call_id
        : null,
    costUsd:
      typeof r.cost_usd === "number" &&
      Number.isFinite(r.cost_usd) &&
      r.cost_usd >= 0
        ? r.cost_usd
        : null,
    requestId:
      typeof r.request_id === "string" &&
      /^req_[A-Za-z0-9]{1,64}$/.test(r.request_id)
        ? r.request_id
        : null,
  };
}

const LLM_SELECT_COLUMNS = `ts, run_id, task, model, ok, tokens, duration_ms,
  prompt_chars, error, prompt_tokens, completion_tokens, cached_tokens,
  error_code, error_status, route, provider, call_id, cost_usd, request_id`;

const LLM_ATTEMPTS_LIMIT = 2000;

interface LlmCallQueryResult {
  attempts: LlmCallRow[];
  truncated: boolean;
}

function finishLlmQuery(results: unknown): LlmCallQueryResult {
  const rows = (results ?? []) as LlmCallDbRow[];
  const attempts = rows.map(mapLlmCallRow).sort((a, b) => a.ts - b.ts);
  return { attempts, truncated: rows.length >= LLM_ATTEMPTS_LIMIT };
}

async function queryLlmCallsByRunId(
  db: DbReader,
  where: string,
  binds: string[]
): Promise<LlmCallQueryResult> {
  const { results } = await db
    .prepare(
      `SELECT ${LLM_SELECT_COLUMNS}
       FROM llm_calls
       WHERE ${where}
       ORDER BY ts ASC
       LIMIT ${LLM_ATTEMPTS_LIMIT}`
    )
    .bind(...binds)
    .all<LlmCallDbRow>();
  return finishLlmQuery(results);
}

async function loadLlmSummariesForRuns(
  db: DbReader,
  runIds: string[]
): Promise<Map<string, RunLlmSummary>> {
  const out = new Map<string, RunLlmSummary>();
  if (runIds.length === 0) return out;
  const placeholders = runIds.map(() => "?").join(",");

  const agg = await db
    .prepare(
      `SELECT run_id,
              COUNT(*) AS calls,
              SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failures,
              SUM(COALESCE(tokens, 0)) AS tokens,
              SUM(COALESCE(duration_ms, 0)) AS duration_ms,
              SUM(COALESCE(cached_tokens, 0)) AS cached_sum,
              COUNT(cached_tokens) AS cached_known
       FROM llm_calls
       WHERE run_id IN (${placeholders})
       GROUP BY run_id`
    )
    .bind(...runIds)
    .all<{
      run_id: string | null;
      calls: number;
      failures: number | null;
      tokens: number | null;
      duration_ms: number | null;
      cached_sum: number | null;
      cached_known: number | null;
    }>();

  for (const row of agg.results ?? []) {
    const runId = safeRunId(row.run_id);
    if (!runId) continue;
    const cachedKnown = Number(row.cached_known ?? 0) > 0;
    out.set(runId, {
      calls: Number(row.calls ?? 0),
      failures: Number(row.failures ?? 0),
      tokens: Number(row.tokens ?? 0),
      cachedTokens: cachedKnown ? Number(row.cached_sum ?? 0) : null,
      durationMs: Number(row.duration_ms ?? 0),
      models: [],
      attempts: [],
    });
  }

  const models = await db
    .prepare(
      `SELECT run_id, model, MIN(ts) AS first_ts
       FROM llm_calls
       WHERE run_id IN (${placeholders})
       GROUP BY run_id, model
       ORDER BY run_id ASC, first_ts ASC`
    )
    .bind(...runIds)
    .all<{ run_id: string | null; model: string }>();

  for (const row of models.results ?? []) {
    const runId = safeRunId(row.run_id);
    if (!runId) continue;
    out.get(runId)?.models.push(sanitizeText(row.model, 160) ?? "unknown");
  }

  return out;
}

function attachLlmSummariesToRuns(
  runs: WorkflowRunRow[],
  summaries: Map<string, RunLlmSummary>
): WorkflowRunRow[] {
  if (runs.length === 0) return runs;
  return runs.map((run) => {
    const summary = summaries.get(run.id);
    return summary ? { ...run, llm: summary } : run;
  });
}

async function loadLlmCallsForRun(
  db: DbReader,
  runId: string
): Promise<LlmCallQueryResult> {
  return queryLlmCallsByRunId(db, "run_id = ?", [runId]);
}

export type RunAttemptsStatus = "ready" | "unavailable";
export interface RunAttemptsResult {
  attempts: LlmCallRow[];
  status: RunAttemptsStatus;
  truncated: boolean;
}

export interface SystemOverview {
  totals: SystemStats["totals"];
  tokens: { total: number; avgPerItem: number };
  runsToday: number;
  lastRun: WorkflowRunRow | null;
  latestTldrDate: string | null;
  databaseBytes: number | null;
}

export async function loadSystemOverview(
  db: DbReader
): Promise<SystemOverview> {
  const [row, databaseBytes] = await Promise.all([
    batchNamed(db, [
      ["itemTotals", db.prepare(SQL.itemTotals)],
      ["translationTotals", db.prepare(SQL.translationTotals)],
      ["tldr", db.prepare(SQL.tldrCount)],
      ["subscribers", db.prepare(SQL.subscribersCount)],
      ["sources", db.prepare(SQL.sourcesCount)],
      ["itemSources", db.prepare(SQL.itemSourcesCount)],
      ["runs", db.prepare(runsSelectSql(30))],
      ["latestTldr", db.prepare(SQL.latestTldr)],
      ["contentEdits", db.prepare(SQL.contentEdits)],
    ]),
    loadDatabaseBytes(db),
  ]);

  const runRows = resultRows<RunDbRow>(row.runs).map(normalizeRunRow);
  const totals = tableTotals(row);

  return {
    totals: {
      items: totals.items,
      translations: totals.translations,
      tldrSnapshots: firstRow<{ c: number }>(row.tldr)?.c ?? 0,
      subscribers: firstRow<{ c: number }>(row.subscribers)?.c ?? 0,
      sources: firstRow<{ c: number }>(row.sources)?.c ?? 0,
      itemSourcesRows: firstRow<{ c: number }>(row.itemSources)?.c ?? 0,
      viTitles: totals.viTitles,
      viSummaries: totals.viSummaries,
      contentEdits: firstRow<{ c: number }>(row.contentEdits)?.c ?? 0,
    },
    tokens: { total: totals.tokenTotal, avgPerItem: totals.tokenAvg },
    runsToday: countRunsToday(runRows),
    lastRun: runRows[0] ?? null,
    latestTldrDate: firstRow<{ date: string }>(row.latestTldr)?.date ?? null,
    databaseBytes,
  };
}

export interface SystemActivity {
  itemsPerDay: DayCount[];
  itemsIngestPerDay: ItemsIngestDay[];
  windowDays: number;
  itemsByStatus: NamedCount[];
  itemsBySource: NamedCount[];
  itemsByCategory: NamedCount[];
}

export async function loadSystemActivity(
  db: DbReader
): Promise<SystemActivity> {
  const [itemGroups, perDay, ingestPerDay] = await db.batch([
    db.prepare(SQL.itemGroups),
    db.prepare(SQL.itemsPerDay),
    db.prepare(SQL.itemsIngestPerDay),
  ]);
  const groups = resultRows<ItemGroupRow>(itemGroups);
  return {
    itemsByStatus: countGroups(groups, "status"),
    itemsBySource: countGroups(groups, "source_id", TOP_GROUPS),
    itemsByCategory: countGroups(groups, "category", TOP_GROUPS),
    itemsPerDay: resultRows<DayCount>(perDay),
    itemsIngestPerDay: resultRows<ItemsIngestDay>(ingestPerDay),
    windowDays: DATA_WINDOW_DAYS,
  };
}

export async function loadSystemRuns(db: DbReader): Promise<WorkflowRunRow[]> {
  const { results } = await db.prepare(runsSelectSql(30)).all<RunDbRow>();
  const runRows = (results ?? []).map(normalizeRunRow);
  if (runRows.length === 0) return runRows;
  try {
    const summaries = await loadLlmSummariesForRuns(
      db,
      runRows.map((run) => run.id)
    );
    return attachLlmSummariesToRuns(runRows, summaries);
  } catch {
    return runRows;
  }
}

export interface RunCollectedItem {
  title: string;
  url: string;
}

const RUN_ITEMS_CAP = 200;

export async function loadRunItems(
  db: DbReader,
  runId: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ items: RunCollectedItem[]; truncated: boolean }> {
  const run = await db
    .prepare(
      "SELECT started_at, finished_at FROM workflow_runs WHERE id = ? LIMIT 1"
    )
    .bind(runId)
    .first<{ started_at: number | null; finished_at: number | null }>();
  const window = run
    ? runItemWindow(run.started_at, run.finished_at, nowSec)
    : null;
  if (!window) return { items: [], truncated: false };
  const { results } = await db
    .prepare(
      `SELECT title, url FROM items
       WHERE fetched_at >= ? AND fetched_at <= ?
       ORDER BY fetched_at DESC
       LIMIT ?`
    )
    .bind(window.from, window.to, RUN_ITEMS_CAP + 1)
    .all<RunCollectedItem>();
  const rows = results ?? [];
  return {
    items: rows.slice(0, RUN_ITEMS_CAP),
    truncated: rows.length > RUN_ITEMS_CAP,
  };
}

export async function loadRunAttempts(
  db: DbReader,
  runId: string
): Promise<RunAttemptsResult> {
  const { attempts, truncated } = await loadLlmCallsForRun(db, runId);
  return { attempts, status: "ready", truncated };
}

export interface ClaudeReviewUsage {
  runs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string | null;
}

export interface SystemLlm {
  windowDays: number;
  llmCallsPerDay: LlmDayTaskCount[];
  llmTokensByModel: LlmDayModelCount[];
  tokens: { total: number; avgPerItem: number; perDay: DayCount[] };
  /** Edition review on Claude. Separate from ingest llm_calls. */
  claude: ClaudeReviewUsage;
}

async function loadClaudeReviewUsage(db: DbReader): Promise<ClaudeReviewUsage> {
  const empty: ClaudeReviewUsage = {
    runs: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    model: null,
  };
  try {
    const { results } = await db
      .prepare(
        `SELECT model, input_tokens, output_tokens, cost_usd, status
         FROM agent_runs
         WHERE started_at >= (unixepoch('now') - ${LLM_WINDOW_DAYS} * 86400) * 1000
         ORDER BY started_at DESC
         LIMIT 60`
      )
      .all<{
        model: string | null;
        input_tokens: number | null;
        output_tokens: number | null;
        cost_usd: number | null;
        status: string;
      }>();
    const rows = results ?? [];
    const done = rows.filter((row) => row.status === "done");
    return {
      runs: done.length,
      inputTokens: done.reduce((sum, row) => sum + (row.input_tokens ?? 0), 0),
      outputTokens: done.reduce(
        (sum, row) => sum + (row.output_tokens ?? 0),
        0
      ),
      costUsd: done.reduce((sum, row) => sum + (row.cost_usd ?? 0), 0),
      model: rows[0]?.model ?? null,
    };
  } catch {
    return empty;
  }
}

export async function loadSystemLlm(db: DbReader): Promise<SystemLlm> {
  const [llmPerDay, llmByModel, itemTotals, tokenPerDayRes] = await db.batch([
    db.prepare(SQL.llmCallsPerDay),
    db.prepare(SQL.llmTokensByModel),
    db.prepare(SQL.itemTotals),
    db.prepare(SQL.tokenPerDay),
  ]);
  const totals = tableTotals({ itemTotals });

  return {
    windowDays: LLM_WINDOW_DAYS,
    llmCallsPerDay: resultRows<{
      date: string;
      task: string;
      calls: number;
      failures: number;
      tokens: number | null;
    }>(llmPerDay).map((r) => ({ ...r, tokens: r.tokens ?? 0 })),
    llmTokensByModel: resultRows<{
      date: string;
      model: string;
      calls: number;
      failures: number;
      tokens: number | null;
    }>(llmByModel).map((r) => ({ ...r, tokens: r.tokens ?? 0 })),
    tokens: {
      total: totals.tokenTotal,
      avgPerItem: totals.tokenAvg,
      perDay: resultRows<{ date: string; count: number | null }>(
        tokenPerDayRes
      ).map((r) => ({ date: r.date, count: r.count ?? 0 })),
    },
    claude: await loadClaudeReviewUsage(db),
  };
}

export interface SystemSources {
  ingestSources: IngestSourceRow[];
  lastRunBySource: Record<string, number> | undefined;
  volume: NamedCount[];
  health: Record<string, SourceHealthView>;
  stale: string[];
  failing: string[];
  healthRunAt: number | null;
  imageCoverage: ImageCoverageRow[];
}

export function mergeSourceHealth(
  sources: IngestSourceRow[],
  stats: WorkflowRunStats | null
): {
  health: Record<string, SourceHealthView>;
  stale: string[];
  failing: string[];
} {
  const health: Record<string, SourceHealthView> = {};
  const stale: string[] = [];
  const failing: string[] = [];
  const recorded = stats?.sourceHealth;
  for (const source of sources) {
    const raw = recorded?.[source.id];
    if (!source.enabled) {
      health[source.id] = {
        observed: true,
        fetched: 0,
        scored: 0,
        accepted: 0,
        rejected: 0,
        merged: 0,
        skipReason: "disabled",
        emptyRuns: 0,
        failedRuns: 0,
        stale: false,
        staleAfterRuns: 0,
        failing: false,
        failAfterRuns: 0,
      };
      continue;
    }
    if (!raw) {
      health[source.id] = {
        observed: false,
        fetched: 0,
        scored: 0,
        accepted: 0,
        rejected: 0,
        merged: 0,
        skipReason: "",
        emptyRuns: 0,
        failedRuns: 0,
      };
      continue;
    }
    const parsed = parseRunSourceHealth(raw);
    if (!parsed) {
      health[source.id] = {
        observed: false,
        fetched: 0,
        scored: 0,
        accepted: 0,
        rejected: 0,
        merged: 0,
        skipReason: "",
        emptyRuns: 0,
        failedRuns: 0,
      };
      continue;
    }
    const threshold = sourceStaleThreshold(source.id);
    const isStale =
      source.type !== "push" &&
      parsed.skipReason !== "disabled" &&
      parsed.emptyRuns >= threshold;
    if (isStale) stale.push(source.id);
    const isFailing =
      source.type !== "push" &&
      parsed.skipReason !== "disabled" &&
      parsed.failedRuns >= FETCH_FAILED_ALERT_RUNS;
    if (isFailing) failing.push(source.id);
    health[source.id] = {
      ...parsed,
      observed: true,
      stale: isStale,
      staleAfterRuns: threshold,
      failing: isFailing,
      failAfterRuns: FETCH_FAILED_ALERT_RUNS,
    };
  }
  return { health, stale, failing };
}

export function sourceStaleThreshold(id: string): number {
  return staleAfterRunsFor(id);
}

export async function loadSystemSources(db: DbReader): Promise<SystemSources> {
  const [sourceRows, bySource, lastRunRes, coverageRes] = await db.batch([
    db.prepare(SQL.ingestSources),
    db.prepare(SQL.bySource),
    db.prepare(runsSelectSql(1)),
    db.prepare(IMAGE_COVERAGE_SQL),
  ]);
  const lastRun =
    resultRows<RunDbRow>(lastRunRes).map(normalizeRunRow)[0] ?? null;
  const ingestSources =
    resultRows<Parameters<typeof mapSourceRow>[0]>(sourceRows).map(
      mapSourceRow
    );
  const { health, stale, failing } = mergeSourceHealth(
    ingestSources,
    lastRun?.stats
  );
  return {
    ingestSources,
    volume: resultRows<NamedCount>(bySource),
    lastRunBySource: lastRun?.stats?.bySource,
    health,
    stale,
    failing,
    healthRunAt: lastRun?.started_at ?? null,
    imageCoverage: resultRows<ImageCoverageRow>(coverageRes),
  };
}

export async function loadSystemStats(
  db: DbReader,
  env: {
    ANYROUTER_MODEL?: string;
    ANYROUTER_TRANSLATE_MODEL?: string;
    ANYROUTER_TLDR_MODEL?: string;
    ANYROUTER_JEV_MODEL?: string;
  } = {}
): Promise<SystemStats> {
  const [row, databaseBytes] = await Promise.all([
    batchNamed(db, [
      ["itemTotals", db.prepare(SQL.itemTotals)],
      ["translationTotals", db.prepare(SQL.translationTotals)],
      ["tldr", db.prepare(SQL.tldrCount)],
      ["subscribers", db.prepare(SQL.subscribersCount)],
      ["sources", db.prepare(SQL.sourcesCount)],
      ["itemSources", db.prepare(SQL.itemSourcesCount)],
      ["itemGroups", db.prepare(SQL.itemGroups)],
      ["perDay", db.prepare(SQL.itemsPerDay)],
      ["runs", db.prepare(runsSelectSql(30))],
      ["latestTldr", db.prepare(SQL.latestTldr)],
      ["ingestSources", db.prepare(SQL.ingestSources)],
      ["tokenPerDay", db.prepare(SQL.tokenPerDay)],
      ["contentEdits", db.prepare(SQL.contentEdits)],
    ]),
    loadDatabaseBytes(db),
  ]);

  const totals = tableTotals(row);
  const tokenPerDay = resultRows<{ date: string; count: number | null }>(
    row.tokenPerDay
  ).map((r) => ({ date: r.date, count: r.count ?? 0 }));

  const groups = resultRows<ItemGroupRow>(row.itemGroups);
  const runRowsRaw = resultRows<RunDbRow>(row.runs).map(normalizeRunRow);
  const runsToday = countRunsToday(runRowsRaw);

  let llmCallsPerDay: LlmDayTaskCount[] = [];
  let runRows = runRowsRaw;
  try {
    llmCallsPerDay = await loadLlmCallsPerDay(db);
  } catch {
    llmCallsPerDay = [];
  }
  try {
    const summaries = await loadLlmSummariesForRuns(
      db,
      runRowsRaw.map((run) => run.id)
    );
    runRows = attachLlmSummariesToRuns(runRowsRaw, summaries);
  } catch {}

  return {
    totals: {
      items: totals.items,
      translations: totals.translations,
      tldrSnapshots: firstRow<{ c: number }>(row.tldr)?.c ?? 0,
      subscribers: firstRow<{ c: number }>(row.subscribers)?.c ?? 0,
      sources: firstRow<{ c: number }>(row.sources)?.c ?? 0,
      itemSourcesRows: firstRow<{ c: number }>(row.itemSources)?.c ?? 0,
      viTitles: totals.viTitles,
      viSummaries: totals.viSummaries,
      contentEdits: firstRow<{ c: number }>(row.contentEdits)?.c ?? 0,
    },
    databaseBytes,
    itemsByStatus: countGroups(groups, "status"),
    itemsBySource: countGroups(groups, "source_id", TOP_GROUPS),
    itemsByCategory: countGroups(groups, "category", TOP_GROUPS),
    itemsPerDay: resultRows<DayCount>(row.perDay),
    tokens: {
      total: totals.tokenTotal,
      avgPerItem: totals.tokenAvg,
      perDay: tokenPerDay,
    },
    runs: runRows,
    runsToday,
    lastRun: runRows[0] ?? null,
    latestTldrDate: firstRow<{ date: string }>(row.latestTldr)?.date ?? null,
    models: getModelChains(env),
    llmCallsPerDay,
    ingestSources: resultRows<Parameters<typeof mapSourceRow>[0]>(
      row.ingestSources
    ).map(mapSourceRow),
  };
}
