import { hasFailedStep } from "../src/lib/run-health.js";
import { reportHealthAlert } from "./bugsink.js";
import {
  type ClusterGateTally,
  evaluateClusterGate,
  mergeClusterGate,
  parseClusterGate,
} from "./cluster-gate.js";
import {
  DAILY_REEL_DISPATCH_PREFIX,
  dailyReelDispatchKey,
  dispatchDailyReel,
  dispatchFailedIssue,
  shouldDispatchDailyReel,
} from "./daily-reel-dispatch.js";
import {
  DANGLING_MERGES_SQL,
  type DanglingMerges,
  danglingMergesFromRows,
  evaluateDanglingMerges,
} from "./dangling-merges.js";
import {
  checkDayVideo,
  DAY_VIDEO_CONFIRMED_PREFIX,
  dayVideoConfirmedKey,
  shouldCheckDayVideo,
} from "./day-video-watchdog.js";
import {
  evaluateImageCoverage,
  IMAGE_COVERAGE_SQL,
  type ImageCoverageRow,
} from "./image-coverage.js";
import { NOT_SELECTED_REASON } from "./ingest/mode.js";
import { flushLlmCallWrites } from "./llm-call-log.js";
import type { AlertEvent, AlertSeverity } from "./notify/alert.js";
import {
  type DailySummary,
  dailySummaryKey,
  formatDailySummary,
  type ModelStat,
  notifyOwner,
  sendOwnerDm,
  shouldSendDailySummary,
} from "./owner-alerts.js";
import type { RunStepInfo } from "./run-stats.js";
import type { SourceRunHealth } from "./source-health.js";
import { getLocalHourAndDate } from "./subscribe/send.js";
import { AUDIENCE_TIMEZONE, isActiveHour } from "./time.js";
import { evaluateTraffic, fetchTraffic } from "./traffic.js";
import {
  evaluateViEnglish,
  mergeViEnglish,
  parseViEnglish,
  VI_ENGLISH_WINDOW_MS,
  type ViEnglishTally,
} from "./translation-english.js";
import type { Env } from "./types.js";
import {
  NOT_DRY_RUN_SQL,
  WORKFLOW_RUN_STARTED_AT_ORDER_SQL,
} from "./workflow-run.js";
import { keepYoutubeTokenAlive } from "./youtube-token.js";

export const TELEGRAM_QUIET_MS = 26 * 3600 * 1000;
const LLM_FAILURE_RATE = 0.5;
export const LLM_RATE_LIMIT_BURST = 5;
export const LLM_RATE_LIMITED_KEY = "llm-rate-limited";
export const LLM_TASK_FAILING_MIN_ATTEMPTS = 3;
export function llmTaskFailingKey(task: string): string {
  return `llm-task-failing:${task}`;
}
const LLM_MIN_CALLS = 4;
const TLDR_FAIL_STREAK = 3;
export const SOURCE_FAILING_RUNS = 3;
export function sourceFailingKey(id: string): string {
  return `source-failing:${id}`;
}
export function sourceBlockedKey(id: string): string {
  return `source-blocked:${id}`;
}
export const STUCK_SEND_MS = 15 * 60 * 1000;
export const STUCK_SEND_GIVE_UP_MS = 24 * 3600 * 1000;
export function stuckSendKey(channel: string, itemId: string): string {
  return `send-stuck:${channel}:${itemId}`;
}
export const ALERT_COOLDOWN_MS = 6 * 3600 * 1000;
const HISTORY_RUNS = 12;
export const MARKER_PREFIXES = [
  "daily-summary:",
  DAY_VIDEO_CONFIRMED_PREFIX,
  DAILY_REEL_DISPATCH_PREFIX,
];

const FAILURE_RE = /\b(fail(ed|ure|s)?|errors?)\b/i;
const STEP_CHECK_SKIP = new Set(["tldr", "close-run"]);

export interface HealthIssue {
  key: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  evidence?: string[];
  models?: ModelStat[];
}

export interface PriorRun {
  startedAtMs: number | null;
  steps: RunStepInfo[];
  alerts: string[];
}

export interface LlmTaskCount {
  task: string;
  total: number;
  ok: number;
  rateLimited: number;
  models: ModelStat[];
  /** Distinct messages when every failure was our check, not the provider. */
  refusals?: string[];
}

interface StuckSend {
  channel: string;
  itemId: string;
  claimedAtMs: number;
}

export interface HealthInput {
  nowMs: number;
  localHour: number;
  steps: RunStepInfo[];
  telegramLastPostMs: Record<string, number>;
  llm: {
    total: number;
    failed: number;
    rateLimited: number;
    tasks: LlmTaskCount[];
  };
  history: PriorRun[];
  sourceHealth?: Record<string, SourceRunHealth>;
  sendingRows?: StuckSend[];
}

function tldrFailed(steps: RunStepInfo[]): boolean | null {
  const tldr = steps.find((s) => s.name === "tldr");
  if (!tldr || tldr.reason === NOT_SELECTED_REASON) return null;
  return FAILURE_RE.test(tldr.action) || FAILURE_RE.test(tldr.reason ?? "");
}

function failureSummary(m: ModelStat): string {
  const counts = Object.entries(m.statuses).map(([s, n]) => `${s}×${n}`);
  return `${m.model}: ${counts.join(" ")}`;
}

export function evaluateHealth(input: HealthInput): HealthIssue[] {
  const issues: HealthIssue[] = [];

  const failedSteps = input.steps.filter(
    (s) => !STEP_CHECK_SKIP.has(s.name) && hasFailedStep({ steps: [s] })
  );
  if (failedSteps.length > 0) {
    issues.push({
      key: "step-failed",
      severity: "warning",
      title: "Pipeline step failed",
      detail: failedSteps
        .map((s) => `${s.name}: ${s.action}${s.reason ? ` (${s.reason})` : ""}`)
        .join("; "),
    });
  }

  for (const [id, health] of Object.entries(input.sourceHealth ?? {})) {
    if (health.failedRuns < SOURCE_FAILING_RUNS) continue;
    if (health.skipReason === "blocked") {
      issues.push({
        key: sourceBlockedKey(id),
        severity: "warning",
        title: "Source blocking the Worker",
        detail: `${id}: the host refused the fetch (HTTP refusal or challenge page) ${health.failedRuns} runs in a row`,
      });
      continue;
    }
    issues.push({
      key: sourceFailingKey(id),
      severity: "warning",
      title: "Source fetch failing",
      detail: `${id}: fetch failed ${health.failedRuns} runs in a row`,
    });
  }

  for (const row of input.sendingRows ?? []) {
    const ageMs = input.nowMs - row.claimedAtMs;
    if (ageMs < STUCK_SEND_MS || ageMs > STUCK_SEND_GIVE_UP_MS) continue;
    issues.push({
      key: stuckSendKey(row.channel, row.itemId),
      severity: "warning",
      title: "Notification send stuck",
      detail: `${row.channel} ${row.itemId}: claimed ${Math.floor(ageMs / 60000)} min ago with no outcome recorded. It is never retried, so it may or may not have been posted.`,
    });
  }

  const { total, failed } = input.llm;
  if (total >= LLM_MIN_CALLS && failed / total > LLM_FAILURE_RATE) {
    issues.push({
      key: "llm-failure-rate",
      severity: "error",
      title: "LLM calls failing",
      detail: `${failed}/${total} LLM calls exhausted their whole fallback chain this run`,
    });
  }

  if (input.llm.rateLimited >= LLM_RATE_LIMIT_BURST) {
    issues.push({
      key: LLM_RATE_LIMITED_KEY,
      severity: "error",
      title: "LLM quota exhausted (HTTP 429)",
      detail: `${input.llm.rateLimited} LLM calls got HTTP 429 this run; new stories stay unscored and untranslated until the quota window resets`,
    });
  }

  for (const t of input.llm.tasks) {
    const attempts = t.total - t.rateLimited;
    if (t.ok > 0 || attempts < LLM_TASK_FAILING_MIN_ATTEMPTS) continue;
    if (onlyCheckRefusals(t.models)) {
      const why = (t.refusals ?? []).filter(Boolean);
      const reason = why.length > 0 ? `: ${why.join("; ")}` : "";
      issues.push({
        key: `check-refused:${t.task}`,
        severity: "error",
        title: `LLM ${t.task} refused by our check`,
        detail: `All ${attempts} ${t.task} attempts were refused by our check${reason}. The models answered; this is not a provider outage.`,
        models: t.models,
      });
      continue;
    }
    issues.push({
      key: llmTaskFailingKey(t.task),
      severity: "error",
      title: `LLM ${t.task} chain down`,
      detail: `All ${attempts} ${t.task} attempts failed this run (${t.models.map(failureSummary).join(", ")})`,
      models: t.models,
    });
  }

  if (tldrFailed(input.steps)) {
    let streak = 1;
    for (const run of input.history) {
      if (tldrFailed(run.steps) !== true) break;
      streak++;
    }
    if (streak >= TLDR_FAIL_STREAK) {
      issues.push({
        key: "tldr-failing",
        severity: "error",
        title: "TL;DR failing",
        detail: `TL;DR failed ${streak} runs in a row`,
      });
    }
  }

  if (isActiveHour(input.localHour)) {
    for (const [channel, last] of Object.entries(input.telegramLastPostMs)) {
      const quietMs = input.nowMs - last;
      if (quietMs <= TELEGRAM_QUIET_MS) continue;
      issues.push({
        key: `telegram-quiet:${channel}`,
        severity: "warning",
        title: "Telegram channel quiet",
        detail: `${channel}: no post for ${Math.floor(quietMs / 3600000)}h`,
      });
    }
  }

  return issues;
}

export function applyCooldown(
  issues: HealthIssue[],
  history: PriorRun[],
  nowMs: number
): HealthIssue[] {
  const recent = new Set<string>();
  for (const run of history) {
    if (run.startedAtMs === null) continue;
    if (nowMs - run.startedAtMs >= ALERT_COOLDOWN_MS) continue;
    for (const key of run.alerts) recent.add(key);
  }
  return issues.filter((issue) => !recent.has(issue.key));
}

function healthAlertEvent(issue: HealthIssue, nowMs: number) {
  return {
    severity: issue.severity,
    source: "aidr.health",
    title: issue.title,
    summary: issue.detail,
    timestamp: nowMs,
  } satisfies AlertEvent;
}

function toMs(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return v > 1e12 ? v : v * 1000;
}

export function parsePriorRun(row: {
  started_at?: unknown;
  stats?: unknown;
}): PriorRun {
  let stats: { steps?: unknown; alerts?: unknown } = {};
  if (typeof row.stats === "string") {
    try {
      const parsed = JSON.parse(row.stats) as unknown;
      if (parsed && typeof parsed === "object") stats = parsed as typeof stats;
    } catch {}
  }
  const steps = Array.isArray(stats.steps)
    ? (stats.steps as unknown[]).filter(
        (s): s is RunStepInfo =>
          !!s &&
          typeof s === "object" &&
          typeof (s as RunStepInfo).name === "string" &&
          typeof (s as RunStepInfo).action === "string"
      )
    : [];
  const alerts = Array.isArray(stats.alerts)
    ? (stats.alerts as unknown[]).filter(
        (a): a is string => typeof a === "string"
      )
    : [];
  return { startedAtMs: toMs(row.started_at), steps, alerts };
}

async function readHistory(env: Env, runId: string): Promise<PriorRun[]> {
  const { results } = await env.DB.prepare(
    `SELECT started_at, stats FROM workflow_runs WHERE id != ? AND ${NOT_DRY_RUN_SQL} ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC LIMIT ?`
  )
    .bind(runId, HISTORY_RUNS)
    .all<{ started_at: unknown; stats: unknown }>();
  return (results ?? []).map(parsePriorRun);
}

async function readTelegramLastPost(env: Env): Promise<Record<string, number>> {
  const { results } = await env.DB.prepare(
    `SELECT channel, MAX(posted_at) AS last FROM notifications
     WHERE channel LIKE 'telegram%' AND status = 'sent' GROUP BY channel`
  ).all<{ channel: string; last: number | null }>();
  const last: Record<string, number> = {};
  for (const row of results ?? []) {
    const ms = toMs(row.last);
    if (ms !== null) last[row.channel] = ms;
  }
  return last;
}

async function readSendingRows(env: Env): Promise<StuckSend[]> {
  try {
    const { results } = await env.DB.prepare(
      `SELECT channel, item_id, posted_at FROM notifications
       WHERE status = 'sending' ORDER BY posted_at DESC LIMIT 50`
    ).all<{ channel: string; item_id: string; posted_at: unknown }>();
    const rows: StuckSend[] = [];
    for (const row of results ?? []) {
      const claimedAtMs = toMs(row.posted_at);
      if (claimedAtMs !== null) {
        rows.push({ channel: row.channel, itemId: row.item_id, claimedAtMs });
      }
    }
    return rows;
  } catch (error) {
    console.error("health-check sending rows read failed:", error);
    return [];
  }
}

const CHECK_REFUSAL = new Set(["invalid_response", "check_refused"]);

function onlyCheckRefusals(models: ModelStat[]): boolean {
  const statuses = models.flatMap((model) =>
    Object.keys(model.statuses).filter((status) => status !== "429")
  );
  return (
    statuses.length > 0 && statuses.every((status) => CHECK_REFUSAL.has(status))
  );
}

function refusalMessages(rows: ModelStatRow[]): string[] {
  const seen: string[] = [];
  for (const row of rows) {
    if (row.ok) continue;
    if (row.status) continue;
    if (!row.code || !CHECK_REFUSAL.has(row.code)) continue;
    const message = row.error?.replace(/\s+/g, " ").trim();
    if (!message || seen.includes(message)) continue;
    seen.push(message);
  }
  return seen;
}

interface ModelStatRow {
  model: string;
  ok: number;
  status: number | null;
  code: string | null;
  n: number;
  error?: string | null;
}

function foldModelStats(rows: ModelStatRow[]): ModelStat[] {
  const byModel = new Map<string, ModelStat>();
  for (const row of rows) {
    const m = byModel.get(row.model) ?? {
      model: row.model,
      total: 0,
      failed: 0,
      statuses: {},
    };
    m.total += row.n;
    if (!row.ok) {
      m.failed += row.n;
      const status = String(row.status ?? row.code ?? "error");
      m.statuses[status] = (m.statuses[status] ?? 0) + row.n;
    }
    byModel.set(row.model, m);
  }
  return [...byModel.values()].sort((a, b) => b.total - a.total);
}

export async function readLlmCounts(
  env: Env,
  runId: string
): Promise<HealthInput["llm"]> {
  await flushLlmCallWrites();
  const { results } = await env.DB.prepare(
    `SELECT task, model, ok, error_status AS status, error_code AS code,
     error, COUNT(*) AS n FROM llm_calls WHERE run_id = ?
     GROUP BY task, model, ok, error_status, error_code, error`
  )
    .bind(runId)
    .all<ModelStatRow & { task: string }>();
  const calls = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(1 - ok), 0) AS failed FROM (
       SELECT MAX(ok) AS ok FROM llm_calls WHERE run_id = ?
       GROUP BY COALESCE(call_id, 'row:' || rowid))`
  )
    .bind(runId)
    .all<{ total: number; failed: number }>();
  const rowsByTask = new Map<string, ModelStatRow[]>();
  for (const row of results ?? []) {
    const rows = rowsByTask.get(row.task) ?? [];
    rows.push(row);
    rowsByTask.set(row.task, rows);
  }
  const tasks: LlmTaskCount[] = [...rowsByTask].map(([task, rows]) => {
    const models = foldModelStats(rows);
    const total = models.reduce((n, m) => n + m.total, 0);
    return {
      task,
      total,
      ok: total - models.reduce((n, m) => n + m.failed, 0),
      rateLimited: models.reduce((n, m) => n + (m.statuses["429"] ?? 0), 0),
      models,
      refusals: refusalMessages(rows),
    };
  });
  const sum = (pick: (t: LlmTaskCount) => number) =>
    tasks.reduce((n, t) => n + pick(t), 0);
  return {
    total: calls.results?.[0]?.total ?? 0,
    failed: calls.results?.[0]?.failed ?? 0,
    rateLimited: sum((t) => t.rateLimited),
    tasks,
  };
}

const STATS_FIELD_SQL = (field: string) =>
  `CASE WHEN json_valid(stats) THEN json_extract(stats, '$.${field}') END`;

function alertKeys(json: unknown): string[] {
  if (typeof json !== "string") return [];
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value)
      ? value.filter((a): a is string => typeof a === "string")
      : [];
  } catch {
    return [];
  }
}

async function readRateWindow(
  env: Env,
  runId: string,
  nowMs: number
): Promise<{
  viEnglish: ViEnglishTally;
  clusterGate: ClusterGateTally;
  alerted: Set<string>;
}> {
  const viEnglish: ViEnglishTally[] = [];
  const clusterGate: ClusterGateTally[] = [];
  const alerted = new Set<string>();
  try {
    const { results } = await env.DB.prepare(
      `SELECT ${STATS_FIELD_SQL("viEnglish")} AS vi_english,
              ${STATS_FIELD_SQL("clusterGate")} AS cluster_gate,
              ${STATS_FIELD_SQL("alerts")} AS alerts
       FROM workflow_runs
       WHERE id != ? AND ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} >= ? AND ${NOT_DRY_RUN_SQL}`
    )
      .bind(runId, Math.floor((nowMs - VI_ENGLISH_WINDOW_MS) / 1000))
      .all<{ vi_english: unknown; cluster_gate: unknown; alerts: unknown }>();
    for (const row of results ?? []) {
      viEnglish.push(parseViEnglish(row.vi_english));
      clusterGate.push(parseClusterGate(row.cluster_gate));
      for (const key of alertKeys(row.alerts)) alerted.add(key);
    }
  } catch (error) {
    console.error("health-check rate window read failed:", error);
  }
  return {
    viEnglish: mergeViEnglish(...viEnglish),
    clusterGate: mergeClusterGate(...clusterGate),
    alerted,
  };
}

async function readImageCoverage(env: Env): Promise<ImageCoverageRow[]> {
  try {
    const { results } =
      await env.DB.prepare(IMAGE_COVERAGE_SQL).all<
        Record<keyof ImageCoverageRow, unknown>
      >();
    return (results ?? []).map((r) => ({
      source: String(r.source),
      items24h: Number(r.items24h) || 0,
      usable24h: Number(r.usable24h) || 0,
      items7d: Number(r.items7d) || 0,
      usable7d: Number(r.usable7d) || 0,
    }));
  } catch (error) {
    console.error("health-check image coverage read failed:", error);
    return [];
  }
}

async function readDanglingMerges(env: Env): Promise<DanglingMerges> {
  try {
    const { results } =
      await env.DB.prepare(DANGLING_MERGES_SQL).all<Record<string, unknown>>();
    return danglingMergesFromRows(results ?? []);
  } catch (error) {
    console.error("health-check dangling merges read failed:", error);
    return { total: 0, sample: [] };
  }
}

async function readModelStats(
  env: Env,
  where: string,
  bind: unknown
): Promise<ModelStat[]> {
  const { results } = await env.DB.prepare(
    `SELECT model, ok, error_status AS status, error_code AS code,
     COUNT(*) AS n FROM llm_calls
     WHERE ${where} GROUP BY model, ok, error_status, error_code`
  )
    .bind(bind)
    .all<ModelStatRow>();
  return foldModelStats(results ?? []);
}

export async function readDailySummary(
  env: Env,
  nowMs: number,
  date: string
): Promise<DailySummary> {
  const sinceMs = nowMs - 24 * 3600 * 1000;
  const [runs, posts, models] = await Promise.all([
    env.DB.prepare(
      `SELECT error, items_new, stats, ${STATS_FIELD_SQL("viEnglish")} AS vi_english
       FROM workflow_runs WHERE ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} >= ? AND ${NOT_DRY_RUN_SQL}`
    )
      .bind(Math.floor(sinceMs / 1000))
      .all<{
        error: string | null;
        items_new: number | null;
        stats: unknown;
        vi_english: unknown;
      }>(),
    env.DB.prepare(
      `SELECT channel, COUNT(*) AS n FROM notifications
       WHERE channel LIKE 'telegram%' AND status = 'sent' AND posted_at >= ?
       GROUP BY channel`
    )
      .bind(sinceMs)
      .all<{ channel: string; n: number }>(),
    readModelStats(env, "ts >= ?", sinceMs),
  ]);
  const summary: DailySummary = {
    date,
    runsOk: 0,
    runsFailed: 0,
    itemsNew: 0,
    telegramPosts: {},
    models,
    warnings: {},
    viEnglish: {},
  };
  for (const run of runs.results ?? []) {
    if (run.error) summary.runsFailed++;
    else summary.runsOk++;
    summary.itemsNew += run.items_new ?? 0;
    summary.viEnglish = mergeViEnglish(
      summary.viEnglish,
      parseViEnglish(run.vi_english)
    );
    for (const key of parsePriorRun(run).alerts) {
      if (MARKER_PREFIXES.some((prefix) => key.startsWith(prefix))) continue;
      summary.warnings[key] = (summary.warnings[key] ?? 0) + 1;
    }
  }
  for (const row of posts.results ?? []) {
    summary.telegramPosts[row.channel] = row.n;
  }
  return summary;
}

async function maybeSendDailySummary(
  env: Env,
  nowMs: number,
  history: PriorRun[]
): Promise<string | null> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_OWNER_CHAT_ID) return null;
  const { hour, date } = getLocalHourAndDate(nowMs, AUDIENCE_TIMEZONE);
  if (!shouldSendDailySummary(hour, date, history)) return null;
  try {
    const summary = await readDailySummary(env, nowMs, date);
    const outcome = await sendOwnerDm(env, formatDailySummary(summary));
    return outcome === "failed" ? null : dailySummaryKey(date);
  } catch (error) {
    console.error("daily summary failed:", error);
    return null;
  }
}

export async function runHealthCheck(
  env: Env,
  input: {
    runId: string;
    steps: RunStepInfo[];
    viEnglish?: ViEnglishTally;
    clusterGate?: ClusterGateTally;
    sourceHealth?: Record<string, SourceRunHealth>;
    dryRun?: boolean;
  }
): Promise<string[]> {
  if (input.dryRun) return [];
  try {
    const nowMs = Date.now();
    const [
      history,
      telegramLastPostMs,
      llm,
      window,
      imageCoverage,
      dangling,
      traffic,
      sendingRows,
    ] = await Promise.all([
      readHistory(env, input.runId),
      readTelegramLastPost(env),
      readLlmCounts(env, input.runId),
      readRateWindow(env, input.runId, nowMs),
      readImageCoverage(env),
      readDanglingMerges(env),
      fetchTraffic(env, nowMs),
      readSendingRows(env),
    ]);
    if (traffic.status !== "ok") {
      console.warn(
        `health-check traffic skipped: ${traffic.status} (${traffic.reason})`
      );
    }
    const local = getLocalHourAndDate(nowMs, AUDIENCE_TIMEZONE);
    const issues = evaluateHealth({
      nowMs,
      localHour: local.hour,
      steps: input.steps,
      telegramLastPostMs,
      llm,
      history,
      sourceHealth: input.sourceHealth,
      sendingRows,
    });
    issues.push(
      ...evaluateViEnglish(
        mergeViEnglish(window.viEnglish, input.viEnglish ?? {}),
        window.alerted
      ),
      ...evaluateClusterGate(
        mergeClusterGate(window.clusterGate, input.clusterGate ?? {}),
        window.alerted
      ),
      ...evaluateImageCoverage(imageCoverage, window.alerted),
      ...evaluateDanglingMerges(dangling, window.alerted),
      ...evaluateTraffic(traffic, window.alerted)
    );
    const youtubeToken = await keepYoutubeTokenAlive(env, nowMs);
    if (youtubeToken) issues.push(youtubeToken);
    const markers: string[] = [];
    if (shouldDispatchDailyReel(local.hour, local.date, history)) {
      const dispatch = await dispatchDailyReel(env, local.date, nowMs);
      if (dispatch.kind === "no-token") {
        console.warn(
          "daily-reel dispatch: GITHUB_ALERT_TOKEN is not set, daily-reel-kick.yml starts the run"
        );
      } else if (dispatch.kind === "failed") {
        console.warn(`daily-reel dispatch failed: ${dispatch.why}`);
        if (dispatch.lasting)
          issues.push(dispatchFailedIssue(local.date, dispatch.why));
      } else {
        markers.push(dailyReelDispatchKey(local.date));
      }
    }
    if (shouldCheckDayVideo(local.hour, local.date, history, nowMs)) {
      const dayVideo = await checkDayVideo(env, local.date, nowMs);
      if (dayVideo.kind === "alert") issues.push(dayVideo.issue);
      if (dayVideo.kind === "confirmed")
        markers.push(dayVideoConfirmedKey(local.date));
    }
    const fresh = applyCooldown(issues, history, nowMs);
    await Promise.all(
      fresh.map((issue) =>
        reportHealthAlert(env, healthAlertEvent(issue, nowMs), issue.key)
      )
    );
    const keys = [...fresh.map((issue) => issue.key), ...markers];
    if (
      fresh.length > 0 &&
      (env.TELEGRAM_OWNER_CHAT_ID || env.GITHUB_ALERT_TOKEN)
    ) {
      const models = await readModelStats(env, "run_id = ?", input.runId);
      const telegramQuietHours: Record<string, number> = {};
      for (const [channel, last] of Object.entries(telegramLastPostMs)) {
        telegramQuietHours[channel] = Math.floor((nowMs - last) / 3600000);
      }
      await notifyOwner(env, fresh, {
        runId: input.runId,
        nowMs,
        models,
        telegramQuietHours,
      });
    }
    const summaryKey = await maybeSendDailySummary(env, nowMs, history);
    if (summaryKey) keys.push(summaryKey);
    return keys;
  } catch (error) {
    console.error("health-check failed:", error);
    return [];
  }
}
