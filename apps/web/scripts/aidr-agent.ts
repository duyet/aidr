#!/usr/bin/env tsx
/**
 * Local agent CLI: audit production and run or rerun pipeline steps without
 * sending any email or Telegram.
 *
 * Usage (from repo root):
 *   pnpm --filter @aidr/web agent audit [--run <id>] [--runs N]
 *   pnpm --filter @aidr/web agent diagnose
 *     (GET /api/admin/diagnostics: verdicts on ingest, the last run,
 *     traffic against its 7-day baseline, stuck rows and open alerts)
 *   pnpm --filter @aidr/web agent clients
 *     (GET /api/admin/clients: requests per client bucket, last 7 days)
 *   pnpm --filter @aidr/web agent ranking [--limit N]
 *   pnpm --filter @aidr/web agent freshness [--limit N]
 *     (shadow freshness verdicts from story_freshness; read-only SELECT)
 *   pnpm --filter @aidr/web agent tldr-preview
 *   pnpm --filter @aidr/web agent tldr-regenerate [--date YYYY-MM-DD]
 *     [--dry-run]   (writes the row only if it is a model digest)
 *   pnpm --filter @aidr/web agent run [--steps a,b] [--force] [--wait]
 *   pnpm --filter @aidr/web agent rerun <step> [--force] [--wait]
 *   pnpm --filter @aidr/web agent day-video <YYYY-MM-DD> [--video <url|id>]
 *     [--short <url|id>] [--title <text>] [--lang en|vi] [--clear-video]
 *     [--clear-short] [--delete]
 *   pnpm --filter @aidr/web agent day-video-telegram <YYYY-MM-DD>
 *     --lang en|vi [--chat <id>]   (sends a real Telegram message)
 *   pnpm --filter @aidr/web agent day-video-posted <YYYY-MM-DD>
 *     --channel telegram-en|telegram-vi --ref <chat_id>/<message_id>
 *   pnpm --filter @aidr/web agent unmerge <pairs.json> [--apply]
 *     (dry run reads prod D1 with SELECTs only; --apply writes, sends nothing)
 *   pnpm --filter @aidr/web agent unmerge --dangling [decisions.json] [--apply]
 *     (restores merged rows whose canonical id names no item, #791; same
 *     read-only dry run and undo as unmerge; decisions.json holds
 *     `{ mergedId, sameAs | distinctFrom }` entries for held stories)
 *   pnpm --filter @aidr/web agent unmerge --dangling [decisions.json]
 *     --model-check [--confirm-llm] [--max-calls N]
 *     (#797: prints how many model calls the same-story check needs; with
 *     --confirm-llm the Worker makes them on the production key and stores
 *     the verdicts the dry run and the apply read)
 *   pnpm --filter @aidr/web agent unmerge --undo <batchId>
 *     [--canonical <id,...>] [--apply]
 *     (reverses one apply from its admin_audit rows, or only the named
 *     canonicals' writes in it; dry run by default)
 *   pnpm --filter @aidr/web agent backfill-tags [--apply]
 *     (fallback tags for published stories stored with none; the dry run
 *     reads prod D1 with SELECTs only, neither calls a model; undo with
 *     unmerge --undo <batchId>)
 *   pnpm --filter @aidr/web agent backfill-papers [--days 90]
 *     (Hugging Face Daily Papers of the last N days into the paper catalog,
 *     10 days per call, oldest first, then model links for every Hugging
 *     Face release; idempotent, safe to rerun; no model call)
 *   pnpm --filter @aidr/web agent backfill-models [--since 2020-01-01]
 *     [--csv <path>]
 *     (model release history from Epoch AI's all_ai_models.csv, CC BY 4.0,
 *     downloaded or read from --csv, 100 releases per call, then the
 *     flagship flag of every stored row recomputed; idempotent, safe to
 *     rerun; no model call)
 *   pnpm --filter @aidr/web agent story-caption <item-id>
 *     --channel telegram|telegram-en [--apply]
 *     (rebuilds a sent story post's caption from current D1 text through
 *     the send gates; the dry run prints the old and new caption, --apply
 *     edits the post and writes admin_audit)
 *
 * `run` and `rerun` are dry runs unless `--live` is passed. A dry run sends
 * no email, Telegram or owner alert and only previews the TL;DR, but still
 * writes fetched items to D1 (see apps/web/ALGORITHM.md, "Dry runs").
 * `rerun weekly --wait` previews last week's weekly edition (`weeklyPreview`
 * in the run summary) without writing `weekly_snapshots`.
 * `tldr-regenerate` rebuilds one date's TL;DR row (default today, ICT) and
 * sends nothing; see apps/web/ALGORITHM.md, "Admin regenerate".
 *
 * Reads NEWS_ADMIN_TOKEN and optional AIDR_BASE_URL (default
 * https://aidr.today) from the environment or the repo-root `.env.local`.
 * Prints compact JSON on stdout and a short summary on stderr. Never prints
 * the token.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { latestArchiveDate } from "../src/lib/day-archive";
import type { StoryCaptionResult } from "../worker/admin/handlers/captions";
import type { BackfillTagsResult } from "../worker/admin/handlers/ingest";
import type {
  UndoUnmergeResult,
  UnmergeResult,
} from "../worker/admin/handlers/unmerge";
import type { ClientUsageReport } from "../worker/client-usage";
import { auditClusterGate, parseClusterGate } from "../worker/cluster-gate";
import { clusterPrompt } from "../worker/cluster-llm";
import type { DiagnosticsReport } from "../worker/diagnostics";
import {
  evaluateImageCoverage,
  formatCoverage,
  type ImageCoverageRow,
} from "../worker/image-coverage";
import { isPipelineStep, PIPELINE_STEPS } from "../worker/ingest/mode";
import {
  csvRecords,
  EPOCH_CSV_URL,
  epochReleaseFacts,
} from "../worker/model-releases/epoch";
import { HISTORY_BATCH_MAX } from "../worker/model-releases/store";
import { loadTagBackfill, planTagBackfill } from "../worker/tag-backfill";
import {
  batchPrompt,
  CHECK_DEFAULT_CALLS,
  CHECK_EXISTING_WINDOW,
  CHECK_MAX_CALLS,
  type CheckRunResult,
  driveCheck,
} from "../worker/unmerge/check";
import {
  loadCheckPlan,
  loadDanglingSnapshot,
  loadUnmergeSnapshot,
} from "../worker/unmerge/load";
import {
  type DanglingDecision,
  parseDanglingDecisions,
  parseUnmergePairs,
  planDanglingUnmerge,
  planUnmerge,
  toWirePair,
  unknownDecisionIds,
} from "../worker/unmerge/plan";
import { countUnmerge } from "../worker/unmerge/report";
import { loadUndo, planUndo, scopeUndoRecords } from "../worker/unmerge/undo";
import {
  type Args,
  parseArgs,
  parseStoryCaptionCommand,
  parseUnmergeCommand,
  type UnmergeCommand,
  undoScopeMismatch,
} from "./agent-args";
import { wranglerSelect, wranglerSelectTotals } from "./cf-d1";

const DEFAULT_BASE = "https://aidr.today";
const WAIT_INTERVAL_MS = 15_000;
const WAIT_TIMEOUT_MS = 30 * 60 * 1000;

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);

function readEnvFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf-8").split("\n")) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    out[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

const fileEnv = readEnvFile(path.join(repoRoot, ".env.local"));
const env = (name: string): string | undefined =>
  process.env[name] || fileEnv[name] || undefined;

const base = (env("AIDR_BASE_URL") ?? DEFAULT_BASE).replace(/\/$/, "");

function fail(message: string): never {
  console.error(`aidr-agent: ${message}`);
  process.exit(1);
}

function token(): string {
  const value = env("NEWS_ADMIN_TOKEN");
  if (!value) fail("NEWS_ADMIN_TOKEN is not set (env or .env.local)");
  return value;
}

async function api<T>(
  pathname: string,
  init: { method?: string; body?: unknown; admin?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (init.admin) headers.authorization = `Bearer ${token()}`;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${base}${pathname}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = { body: text.slice(0, 200) };
  }
  if (!response.ok) {
    fail(
      `${init.method ?? "GET"} ${pathname} -> HTTP ${response.status}: ${JSON.stringify(json)}`
    );
  }
  return json as T;
}

function flagNumber(args: Args, name: string, fallback: number): number {
  const raw = args.flags.get(name);
  const n = typeof raw === "string" ? Number(raw) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function print(value: unknown, summary: string): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
  console.error(summary);
}

interface RunStep {
  name: string;
  action: string;
  reason?: string;
}

interface RunRow {
  id: string;
  started_at: number | null;
  finished_at: number | null;
  items_fetched: number | null;
  items_new: number | null;
  error: string | null;
  stats: {
    steps?: RunStep[];
    mode?: string;
    selectedSteps?: string[];
    tldrPreview?: unknown;
    weeklyPreview?: unknown;
    clusterRefs?: unknown;
    clusterGate?: unknown;
    published?: number;
    tokens?: number;
  } | null;
}

function compactRun(run: RunRow) {
  return {
    id: run.id,
    started_at: run.started_at,
    finished_at: run.finished_at,
    finished: isFinished(run),
    error: run.error,
    mode: run.stats?.mode ?? "live",
    selectedSteps: run.stats?.selectedSteps,
    fetched: run.items_fetched,
    new: run.items_new,
    published: run.stats?.published,
    tokens: run.stats?.tokens,
    tldrPreview: run.stats?.tldrPreview,
    weeklyPreview: run.stats?.weeklyPreview,
    clusterRefs: run.stats?.clusterRefs,
    clusterGate: auditClusterGate(parseClusterGate(run.stats?.clusterGate)),
    steps: (run.stats?.steps ?? []).map((s) =>
      s.reason
        ? `${s.name}: ${s.action} (${s.reason})`
        : `${s.name}: ${s.action}`
    ),
  };
}

function isFinished(run: RunRow): boolean {
  return (run.stats?.steps ?? []).some((s) => s.name === "close-run");
}

async function loadRuns(): Promise<RunRow[]> {
  const { runs } = await api<{ runs: RunRow[] }>("/api/system/runs");
  return runs ?? [];
}

interface Attempt {
  task: string;
  model: string;
  route?: string[];
  provider?: string | null;
  ok: boolean;
  durationMs: number;
  tokens: number;
  error: string | null;
  errorCode: string | null;
}

async function audit(args: Args): Promise<void> {
  const runCount = flagNumber(args, "runs", 5);
  const [overview, runs, sources] = await Promise.all([
    api<Record<string, unknown>>("/api/system/overview"),
    loadRuns(),
    api<{ imageCoverage?: ImageCoverageRow[] }>("/api/system/sources"),
  ]);
  const wanted = args.flags.get("run");
  const target =
    typeof wanted === "string" ? runs.find((r) => r.id === wanted) : runs[0];
  if (typeof wanted === "string" && !target) {
    fail(`run ${wanted} is not in the last ${runs.length} runs`);
  }
  const attempts = target
    ? await api<{ attempts: Attempt[]; status: string; truncated: boolean }>(
        `/api/system/run-attempts?run_id=${encodeURIComponent(target.id)}`
      )
    : null;
  const lastRun = overview.lastRun as RunRow | undefined;
  const mailFeedback = env("NEWS_ADMIN_TOKEN")
    ? await api<{
        feedback: Array<{
          date: string;
          lang: string;
          yes: number;
          no: number;
        }> | null;
      }>("/api/admin/mail/feedback?days=7", { admin: true }).then(
        (r) => r.feedback
      )
    : null;
  const coverage = sources.imageCoverage ?? [];
  const collapsed = evaluateImageCoverage(coverage, new Set());
  const result = {
    mailFeedback,
    imageCoverage: {
      collapsed: collapsed.map((issue) => issue.detail),
      sources: coverage.map(formatCoverage),
    },
    health: {
      runsToday: overview.runsToday,
      lastRun: lastRun ? compactRun(lastRun) : null,
      totals: overview.totals,
    },
    runs: runs.slice(0, runCount).map(compactRun),
    clusterGate: auditClusterGate(
      ...runs.map((r) => parseClusterGate(r.stats?.clusterGate))
    ),
    attempts: attempts
      ? {
          runId: target?.id,
          status: attempts.status,
          truncated: attempts.truncated,
          calls: attempts.attempts.map((a) => ({
            task: a.task,
            model: a.model,
            route: a.route ?? [],
            provider: a.provider ?? null,
            ok: a.ok,
            durationMs: a.durationMs,
            tokens: a.tokens,
            error: a.error,
            errorCode: a.errorCode,
          })),
        }
      : null,
  };
  const failed = result.attempts?.calls.filter((c) => !c.ok).length ?? 0;
  print(
    result,
    `audit: ${runs.length} runs, latest ${target?.id ?? "none"} (${target ? (isFinished(target) ? "finished" : "running") : "-"}), ${result.attempts?.calls.length ?? 0} LLM attempts, ${failed} failed, ${collapsed.length} sources with collapsed image coverage`
  );
}

async function diagnose(): Promise<void> {
  const report = await api<DiagnosticsReport>("/api/admin/diagnostics", {
    admin: true,
  });
  const { verdicts, ingest, traffic } = report;
  const latest = traffic.status === "ok" ? traffic.hours.at(-1) : undefined;
  const trafficNote = latest
    ? `${verdicts.traffic} (${latest.hour.slice(11, 13)}h ${latest.requests} req vs median ${latest.baseline.requests})`
    : `${verdicts.traffic}${traffic.status === "ok" ? "" : `: ${traffic.reason}`}`;
  print(
    report,
    `diagnose: ingest ${verdicts.ingest}${ingest.stuckRun ? ` (${ingest.stuckRun.id} open ${ingest.stuckRun.ageMin}m)` : ingest.newestFinishedAgeMin === null ? "" : ` (last finished ${ingest.newestFinishedAgeMin}m ago)`}, last run ${verdicts.lastRun}, traffic ${trafficNote}, ${verdicts.stuckRows} stuck rows, open alerts: ${verdicts.openAlerts.join(", ") || "none"}`
  );
}

async function clients(): Promise<void> {
  const report = await api<ClientUsageReport>("/api/admin/clients", {
    admin: true,
  });
  if (report.status !== "ok") {
    print(report, `clients: ${report.status} (${report.reason})`);
    return;
  }
  const totals = new Map<string, number>();
  for (const { client, hits } of report.daily) {
    totals.set(client, (totals.get(client) ?? 0) + hits);
  }
  const line = [...totals]
    .sort((a, b) => b[1] - a[1])
    .map(([client, hits]) => `${client} ${hits}`)
    .join(", ");
  const active = report.active
    .map(
      ({ day, dau, mau, installs }) =>
        `${day} dau ${dau} mau-first ${mau} new ${installs}`
    )
    .join("; ");
  print(
    report,
    `clients (${report.windowDays}d): ${line || "no requests"}\nios active (floor): ${active || "none"}`
  );
}

async function ranking(args: Args): Promise<void> {
  const limit = flagNumber(args, "limit", 20);
  const result = await api<{ items: { rank: number; title: string }[] }>(
    `/api/admin/preview/ranking?limit=${limit}`,
    { admin: true }
  );
  print(
    result,
    `ranking: ${result.items.length} items; #1 ${result.items[0]?.title ?? "-"}`
  );
}

async function freshness(args: Args): Promise<void> {
  const limit = flagNumber(args, "limit", 30);
  const rows = wranglerSelect(
    `SELECT f.checked_at, f.verdict, f.trending_sources, f.article_published_at, i.published_at, i.title, f.domains_json, f.newer_urls_json, f.errors_json FROM story_freshness f JOIN items i ON i.id = f.item_id ORDER BY f.checked_at DESC LIMIT ${limit}`
  );
  const counts: Record<string, number> = {};
  for (const r of rows)
    counts[String(r.verdict)] = (counts[String(r.verdict)] ?? 0) + 1;
  print(rows, `freshness: ${rows.length} rows ${JSON.stringify(counts)}`);
}

async function tldrPreview(): Promise<void> {
  const result = await api<{
    generated: boolean;
    reason: string;
    bullets_en: unknown[];
    bullets_vi: unknown[];
    operationId: string;
  }>("/api/admin/preview/tldr", { method: "POST", admin: true });
  print(
    result,
    `tldr-preview: ${result.bullets_en.length} en / ${result.bullets_vi.length} vi bullets (${result.reason}); LLM calls under ${result.operationId}; nothing written or sent`
  );
}

async function unmerge(args: Args): Promise<void> {
  const command = parseUnmergeCommand(args);
  if ("error" in command) fail(command.error);
  if (command.kind === "undo") return undoUnmergeBatch(command);
  if (command.kind === "dangling") return unmergeDangling(command);
  const raw: unknown = JSON.parse(readFileSync(command.file, "utf-8"));
  const parsed = parseUnmergePairs(
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as { pairs?: unknown }).pairs
      : raw
  );
  if ("error" in parsed) fail(parsed.error);
  if (command.apply) {
    const result = await api<UnmergeResult>("/api/admin/unmerge", {
      method: "POST",
      admin: true,
      body: { pairs: parsed.pairs.map(toWirePair), dryRun: false },
    });
    print(
      result,
      `unmerge: applied ${result.applied?.canonicals ?? 0} canonical(s) as batch ${result.applied?.batchId} (undo: --undo ${result.applied?.batchId}), ${JSON.stringify(result.counts.pairs)}${result.applied?.remaining ? `; ${result.applied.remaining} canonical(s) over the statement budget, rerun --apply` : ""}${result.applied?.stale.length ? `; ${result.applied.stale.length} canonical(s) changed since planning and were not written, rerun --apply` : ""}${result.applied?.failed ? `; stopped at ${result.applied.failed.canonicalId}: ${result.applied.failed.error}` : ""}`
    );
    return;
  }
  const snapshot = await loadUnmergeSnapshot(
    async (sql) => wranglerSelect(sql),
    parsed.pairs
  );
  const plan = planUnmerge(parsed.pairs, snapshot, Date.now());
  const counts = countUnmerge(plan);
  print(
    { dryRun: true, readOnly: wranglerSelectTotals, counts, plan },
    `unmerge dry run (nothing written; ${wranglerSelectTotals.queries} read-only queries): ${JSON.stringify(counts.pairs)}`
  );
}

async function unmergeDangling({
  file,
  apply,
  modelCheck,
}: Extract<UnmergeCommand, { kind: "dangling" }>): Promise<void> {
  const raw: unknown = file
    ? JSON.parse(readFileSync(file, "utf-8"))
    : undefined;
  const decisions =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as { decisions?: unknown }).decisions
      : raw;
  const parsed = parseDanglingDecisions(decisions);
  if ("error" in parsed) fail(parsed.error);
  if (modelCheck) {
    return unmergeModelCheck(modelCheck, decisions, parsed.decisions);
  }
  if (apply) {
    const result = await api<UnmergeResult>("/api/admin/unmerge", {
      method: "POST",
      admin: true,
      body: { dangling: true, decisions, dryRun: false },
    });
    print(
      result,
      `unmerge --dangling: applied ${result.applied?.canonicals ?? 0} story batch(es) as batch ${result.applied?.batchId} (undo: --undo ${result.applied?.batchId}), ${JSON.stringify(result.counts.pairs)}${result.applied?.remaining ? `; ${result.applied.remaining} batch(es) over the statement budget, rerun --apply` : ""}${result.applied?.stale.length ? `; ${result.applied.stale.length} batch(es) changed since planning and were not written, rerun --apply` : ""}${result.applied?.failed ? `; stopped at ${result.applied.failed.canonicalId}: ${result.applied.failed.error}` : ""}`
    );
    return;
  }
  const snapshot = await loadDanglingSnapshot(
    async (sql) => wranglerSelect(sql),
    parsed.decisions
  );
  const unknown = unknownDecisionIds(parsed.decisions, snapshot);
  if (unknown.length > 0) fail(`decisions name no item: ${unknown.join(", ")}`);
  const plan = planDanglingUnmerge(snapshot, Date.now(), parsed.decisions);
  const counts = countUnmerge(plan);
  print(
    { dryRun: true, readOnly: wranglerSelectTotals, counts, plan },
    `unmerge --dangling dry run (nothing written; ${wranglerSelectTotals.queries} read-only queries): ${snapshot.dangling.length} rows in ${plan.canonicals.length} stories, ${JSON.stringify(counts.pairs)}`
  );
}

async function unmergeModelCheck(
  options: NonNullable<
    Extract<UnmergeCommand, { kind: "dangling" }>["modelCheck"]
  >,
  decisions: unknown,
  parsed: DanglingDecision[]
): Promise<void> {
  const select = async (sql: string) => wranglerSelect(sql);
  const snapshot = await loadDanglingSnapshot(select, parsed);
  const unknown = unknownDecisionIds(parsed, snapshot);
  if (unknown.length > 0) fail(`decisions name no item: ${unknown.join(", ")}`);
  const estimate = await loadCheckPlan(select, snapshot, parsed, Date.now());
  const noEvidence = estimate.work.filter((w) => w.live.length === 0).length;
  const promptChars = estimate.batches.reduce((sum, batch) => {
    const prompt = batchPrompt(batch);
    return (
      sum +
      prompt.calls.reduce(
        (n, existing) =>
          n +
          clusterPrompt(prompt.newItems, existing, CHECK_EXISTING_WINDOW)
            .length,
        0
      )
    );
  }, 0);
  console.error(
    `unmerge --dangling --model-check (read-only plan, ${wranglerSelectTotals.queries} queries): ${estimate.work.length} stories need a verdict; ${noEvidence} share no evidence with a live row and are stored without a call; the rest need ${estimate.calls} model call(s) in ${estimate.batches.length} batch(es), ${promptChars} prompt characters in all`
  );
  if (!options.confirmLlm) {
    fail(
      "this calls the production model on its key (#656: never while local evals share it); rerun with --confirm-llm"
    );
  }
  const budget = options.maxCalls ?? Math.max(estimate.calls, 1);
  const largest = Math.max(
    CHECK_DEFAULT_CALLS,
    ...estimate.batches.map((batch) => batch.chunks.length)
  );
  if (largest > CHECK_MAX_CALLS) {
    fail(`a batch needs ${largest} calls, more than one request may make`);
  }
  const run = await driveCheck({
    budget,
    perRequest: largest,
    request: (maxCalls) =>
      api<CheckRunResult>("/api/admin/unmerge/check", {
        method: "POST",
        admin: true,
        body: { confirmLlm: true, decisions, maxCalls },
      }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    report: (line) => console.error(line),
  });
  const summary = `unmerge --dangling --model-check: ${run.calls} call(s) in ${run.requests} request(s), stored ${JSON.stringify(run.stored)}, refs ${JSON.stringify(run.refs)}`;
  if (!run.finished) {
    fail(
      `${summary}; stopped by ${run.stoppedBy}${run.failure ? ` (${run.failure})` : ""}. Verdicts so far are stored; rerun to resume.`
    );
  }
  print(run, `${summary}. Next: the --dangling dry run shows the holds.`);
}

async function undoUnmergeBatch({
  batchId,
  canonicalIds,
  apply,
}: Extract<UnmergeCommand, { kind: "undo" }>): Promise<void> {
  const label = `${batchId}${canonicalIds ? ` (${canonicalIds.length} canonical(s))` : ""}`;
  if (apply) {
    if (canonicalIds) await assertUndoScoped(batchId, canonicalIds);
    const result = await api<UndoUnmergeResult>("/api/admin/unmerge/undo", {
      method: "POST",
      admin: true,
      body: {
        batchId,
        ...(canonicalIds ? { canonicalIds } : {}),
        dryRun: false,
      },
    });
    print(
      result,
      `unmerge undo of ${label}: wrote ${result.applied?.canonicals ?? 0} canonical(s), ${result.applied?.stale.length ?? 0} changed since planning${result.applied?.failed ? `; stopped at ${result.applied.failed.canonicalId}: ${result.applied.failed.error}` : ""}`
    );
    return;
  }
  const { records, state } = await loadUndo(
    async (sql) => wranglerSelect(sql),
    batchId
  );
  if (records.length === 0) fail(`no unmerge audit rows for batch ${batchId}`);
  const scoped = scopeUndoRecords(records, canonicalIds);
  if ("error" in scoped) fail(scoped.error);
  const plan = planUndo(batchId, scoped.records, state);
  const states: Record<string, number> = {};
  for (const c of plan.canonicals) states[c.state] = (states[c.state] ?? 0) + 1;
  print(
    { dryRun: true, readOnly: wranglerSelectTotals, plan },
    `unmerge undo dry run of ${label} (nothing written; ${wranglerSelectTotals.queries} read-only queries): ${JSON.stringify(states)}`
  );
}

async function assertUndoScoped(
  batchId: number,
  canonicalIds: readonly string[]
): Promise<void> {
  const dry = await api<UndoUnmergeResult>("/api/admin/unmerge/undo", {
    method: "POST",
    admin: true,
    body: { batchId, canonicalIds, dryRun: true },
  });
  const mismatch = undoScopeMismatch(
    dry.plan.canonicals.map((c) => c.canonicalId),
    canonicalIds
  );
  if (mismatch) fail(`${mismatch}. Nothing written.`);
}

async function backfillTags(args: Args): Promise<void> {
  if (args.flags.has("apply")) {
    const result = await api<BackfillTagsResult>("/api/admin/tags/backfill", {
      method: "POST",
      admin: true,
      body: { dryRun: false },
    });
    const applied = result.applied;
    print(
      result,
      `backfill-tags: tagged ${applied?.canonicals ?? 0} stories as batch ${applied?.batchId} (undo: unmerge --undo ${applied?.batchId}), ${JSON.stringify(result.counts)}${applied?.remaining ? `; ${applied.remaining} over the statement budget, rerun --apply` : ""}${applied?.stale.length ? `; ${applied.stale.length} changed since planning and were not written, rerun --apply` : ""}${applied?.failed ? `; stopped at ${applied.failed.canonicalId}: ${applied.failed.error}` : ""}`
    );
    return;
  }
  const { rows, known } = await loadTagBackfill(async (sql) =>
    wranglerSelect(sql)
  );
  const plan = planTagBackfill(rows, known, Date.now());
  const counts = {
    tag: plan.tag.length,
    noMatch: plan.noMatch.length,
    recent: plan.recent.length,
  };
  print(
    { dryRun: true, readOnly: wranglerSelectTotals, counts, plan },
    `backfill-tags dry run (nothing written, no model call; ${wranglerSelectTotals.queries} read-only queries): ${JSON.stringify(counts)}`
  );
}

async function backfillPapersCommand(args: Args): Promise<void> {
  const days = Math.min(flagNumber(args, "days", 90), 365);
  const today = new Date().toISOString().slice(0, 10);
  const shift = (date: string, n: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const totals = { fetched: 0, papers: 0, links: 0, modelLinks: 0 };
  const failed: string[] = [];
  for (
    let from = shift(today, 1 - days);
    from <= today;
    from = shift(from, 10)
  ) {
    // A date string, so not Math.min: the window ends at today at most.
    const end = shift(from, 9);
    const to = end < today ? end : today;
    const r = await api<{
      fetched: number;
      papers: number;
      links: number;
      failed: string[];
    }>("/api/admin/papers/backfill", {
      method: "POST",
      admin: true,
      body: { from, to },
    });
    totals.fetched += r.fetched;
    totals.papers += r.papers;
    totals.links += r.links;
    failed.push(...r.failed);
    console.error(
      `papers ${from}..${to}: ${r.fetched} fetched, ${r.papers} changed, ${r.links} story links`
    );
  }
  let after = "";
  for (;;) {
    const r = await api<{
      scanned: number;
      links: number;
      next: string | null;
    }>("/api/admin/papers/backfill-models", {
      method: "POST",
      admin: true,
      body: { after },
    });
    totals.modelLinks += r.links;
    if (!r.next) break;
    after = r.next;
  }
  print(
    { days, totals, failed },
    `backfill-papers: ${days} days, ${totals.fetched} fetched, ${totals.papers} rows changed, ${totals.links} story links, ${totals.modelLinks} model links${failed.length ? `; failed dates ${failed.join(",")} (rerun)` : ""}`
  );
}

async function backfillModelsCommand(args: Args): Promise<void> {
  const raw = args.flags.get("since");
  const since = typeof raw === "string" ? raw : "2020-01-01";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) fail("--since must be YYYY-MM-DD");
  const csvPath = args.flags.get("csv");
  let csv: string;
  if (typeof csvPath === "string") {
    csv = readFileSync(csvPath, "utf8");
  } else {
    const response = await fetch(EPOCH_CSV_URL);
    if (!response.ok) fail(`${EPOCH_CSV_URL}: HTTP ${response.status}`);
    csv = await response.text();
  }
  const facts = epochReleaseFacts(csvRecords(csv), since);
  const totals = {
    releases: facts.length,
    inserted: 0,
    merged: 0,
    rejected: 0,
  };
  for (let i = 0; i < facts.length; i += HISTORY_BATCH_MAX) {
    const r = await api<{ inserted: number; merged: number; rejected: number }>(
      "/api/admin/models/backfill",
      {
        method: "POST",
        admin: true,
        body: { releases: facts.slice(i, i + HISTORY_BATCH_MAX) },
      }
    );
    totals.inserted += r.inserted;
    totals.merged += r.merged;
    totals.rejected += r.rejected;
  }
  let after = "";
  let reclassified = 0;
  for (;;) {
    const r = await api<{ changed: number; next: string | null }>(
      "/api/admin/models/reclassify",
      { method: "POST", admin: true, body: { after } }
    );
    reclassified += r.changed;
    if (!r.next) break;
    after = r.next;
  }
  print(
    { since, totals, reclassified },
    `backfill-models: ${totals.releases} Epoch AI releases since ${since}, ${totals.inserted} under their own key, ${totals.merged} matched to a stored model, ${totals.rejected} rejected; flagship changed on ${reclassified} rows`
  );
}

async function storyCaption(args: Args): Promise<void> {
  const command = parseStoryCaptionCommand(args);
  if ("error" in command) fail(command.error);
  const { itemId, channel, apply } = command;
  const result = await api<StoryCaptionResult>(
    "/api/admin/notify/story-caption",
    {
      method: "POST",
      admin: true,
      body: { channel, itemId, dryRun: !apply },
    }
  );
  const verdict = !result.changed
    ? "unchanged"
    : result.edited
      ? "edited"
      : "would change (dry run; --apply edits it)";
  print(
    result,
    `story-caption ${itemId} on ${channel}: message ${result.messageId} (${result.kind}) ${verdict}`
  );
}

async function tldrRegenerate(args: Args): Promise<void> {
  const raw = args.flags.get("date");
  if (raw === true) fail("--date needs a YYYY-MM-DD value");
  const date = raw ?? latestArchiveDate(Date.now());
  const dryRun = args.flags.has("dry-run");
  const result = await api<{
    written: boolean;
    reason: string;
    bullets_en: unknown[];
    bullets_vi: unknown[];
    operationId: string;
  }>(`/api/admin/tldr/regenerate/${encodeURIComponent(date)}`, {
    method: "POST",
    body: dryRun ? { dryRun: true } : {},
    admin: true,
  });
  print(
    result,
    `tldr-regenerate ${date}${dryRun ? " (dry run)" : ""}: ${result.written ? "written" : "not written"}, ${result.bullets_en.length} en / ${result.bullets_vi.length} vi bullets (${result.reason}); LLM calls under ${result.operationId}; nothing sent`
  );
}

async function dayVideo(args: Args, date: string | undefined): Promise<void> {
  if (!date) fail("day-video needs a YYYY-MM-DD date");
  const pathname = `/api/admin/day-videos/${encodeURIComponent(date)}`;
  const value = (name: string): string | undefined => {
    const raw = args.flags.get(name);
    if (raw === true) fail(`--${name} needs a value`);
    return raw;
  };
  const lang = value("lang");
  if (lang !== undefined && lang !== "en" && lang !== "vi") {
    fail("--lang must be en or vi");
  }
  if (args.flags.has("delete")) {
    const result = await api<{ deleted: boolean }>(
      lang ? `${pathname}?lang=${lang}` : pathname,
      { method: "DELETE", admin: true }
    );
    print(
      result,
      `day-video ${date}${lang ? ` (${lang})` : ""}: ${result.deleted ? "deleted" : "none"}`
    );
    return;
  }
  const body: Record<string, string | null> = {};
  if (lang) body.lang = lang;
  const video = value("video");
  const short = value("short");
  const title = value("title");
  if (video !== undefined) body.video = video;
  if (short !== undefined) body.short = short;
  if (title !== undefined) body.title = title;
  if (args.flags.has("clear-video")) body.video = null;
  if (args.flags.has("clear-short")) body.short = null;
  if (Object.keys(body).filter((key) => key !== "lang").length === 0) {
    fail("day-video needs --video, --short, --title, --clear-* or --delete");
  }
  const result = await api<{
    video: { youtube_id: string | null; short_id: string | null };
    digest_button: string;
  }>(pathname, { method: "PUT", body, admin: true });
  print(
    result,
    `day-video ${date}${lang ? ` (${lang})` : ""}: video=${result.video.youtube_id ?? "-"} short=${result.video.short_id ?? "-"} → ${base}/date/${date} (digest button: ${result.digest_button})`
  );
}

async function dayVideoTelegram(
  args: Args,
  date: string | undefined
): Promise<void> {
  if (!date) fail("day-video-telegram needs a YYYY-MM-DD date");
  const lang = args.flags.get("lang");
  if (lang !== "en" && lang !== "vi") fail("--lang en|vi is required");
  const chat = args.flags.get("chat");
  if (chat === true) fail("--chat needs a value");
  const result = await api<{
    chat_id: string;
    message_id: string;
    digest_button?: string;
  }>(`/api/admin/day-videos/${encodeURIComponent(date)}/telegram`, {
    method: "POST",
    body: { lang, ...(chat ? { chat_id: chat } : {}) },
    admin: true,
  });
  print(
    result,
    `day-video-telegram ${date} (${lang}): message ${result.message_id} in chat ${result.chat_id}${result.digest_button ? ` (digest button: ${result.digest_button})` : ""}`
  );
}

async function dayVideoPosted(
  args: Args,
  date: string | undefined
): Promise<void> {
  if (!date) fail("day-video-posted needs a YYYY-MM-DD date");
  const channel = args.flags.get("channel");
  const ref = args.flags.get("ref");
  if (typeof channel !== "string" || typeof ref !== "string")
    fail("day-video-posted needs --channel and --ref");
  const result = await api<{ channel: string; ref: string }>(
    `/api/admin/day-videos/${encodeURIComponent(date)}/posts`,
    { method: "PUT", body: { channel, ref }, admin: true }
  );
  print(result, `day-video-posted ${date}: ${result.channel} ${result.ref}`);
}

function parseSteps(raw: string | true | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  if (raw === true) fail("--steps needs a comma-separated list");
  const steps = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const unknown = steps.filter((s) => !isPipelineStep(s));
  if (unknown.length > 0) {
    fail(
      `unknown steps: ${unknown.join(", ")} (valid: ${PIPELINE_STEPS.join(", ")})`
    );
  }
  return steps;
}

async function assertDryRunSupported(): Promise<void> {
  const response = await fetch(`${base}/api/admin/preview/ranking?limit=1`, {
    headers: { authorization: `Bearer ${token()}` },
  });
  if (response.status === 404) {
    fail(
      `${base} does not support dry runs or step selection yet (deploy first); nothing was triggered`
    );
  }
  if (!response.ok) {
    fail(
      `dry-run support probe -> HTTP ${response.status}; nothing was triggered`
    );
  }
}

async function trigger(args: Args, steps: string[] | undefined): Promise<void> {
  const live = args.flags.has("live");
  if (live && args.flags.has("dry-run"))
    fail("pass --dry-run or --live, not both");
  const body = {
    ...(args.flags.has("force") ? { force: true } : {}),
    ...(live ? {} : { dryRun: true }),
    ...(steps ? { steps } : {}),
  };
  if (body.dryRun || steps) await assertDryRunSupported();
  const result = await api<{
    id: string | null;
    skipped: boolean;
    reason?: string;
    dryRun?: boolean;
    steps?: string[];
  }>("/api/admin/ingest", { method: "POST", body, admin: true });
  if (body.dryRun && result.id && result.dryRun !== true) {
    fail(
      `server started ${result.id} WITHOUT confirming dry run; it may send email/Telegram. Check /api/system/runs now.`
    );
  }
  const label = live ? "LIVE" : "dry run";
  if (result.skipped || !result.id) {
    print(
      result,
      `${label}: skipped (${result.reason ?? "no id"}); pass --force to bypass`
    );
    return;
  }
  if (!args.flags.has("wait")) {
    print(
      result,
      `${label}: started ${result.id}${steps ? ` steps=${steps.join(",")}` : ""}`
    );
    return;
  }
  console.error(`${label}: started ${result.id}, waiting for close-run...`);
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, WAIT_INTERVAL_MS));
    const run = (await loadRuns()).find((r) => r.id === result.id);
    if (run && isFinished(run)) {
      const compact = compactRun(run);
      print(
        compact,
        `${label}: ${run.id} finished${run.error ? ` with error: ${run.error}` : ""}`
      );
      return;
    }
  }
  fail(`run ${result.id} did not finish within ${WAIT_TIMEOUT_MS / 60000}m`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if ("error" in args) fail(args.error);
  const [command, stepArg] = args.positional;
  switch (command) {
    case "audit":
      return audit(args);
    case "diagnose":
      return diagnose();
    case "clients":
      return clients();
    case "ranking":
      return ranking(args);
    case "freshness":
      return freshness(args);
    case "tldr-preview":
      return tldrPreview();
    case "tldr-regenerate":
      return tldrRegenerate(args);
    case "run":
      return trigger(args, parseSteps(args.flags.get("steps")));
    case "rerun":
      if (!stepArg) fail("rerun needs a step name");
      return trigger(args, parseSteps(stepArg));
    case "day-video":
      return dayVideo(args, stepArg);
    case "day-video-telegram":
      return dayVideoTelegram(args, stepArg);
    case "day-video-posted":
      return dayVideoPosted(args, stepArg);
    case "unmerge":
      return unmerge(args);
    case "backfill-tags":
      return backfillTags(args);
    case "backfill-models":
      return backfillModelsCommand(args);
    case "backfill-papers":
      return backfillPapersCommand(args);
    case "story-caption":
      return storyCaption(args);
    default:
      fail(
        "usage: aidr-agent audit [--run <id>] [--runs N] | diagnose | clients | ranking [--limit N] | freshness [--limit N] | tldr-preview | tldr-regenerate [--date YYYY-MM-DD] [--dry-run] | run [--steps a,b] [--force] [--wait] [--live] | rerun <step> [--force] [--wait] [--live] | day-video <YYYY-MM-DD> [--video <url|id>] [--short <url|id>] [--title <text>] [--lang en|vi] [--clear-video] [--clear-short] [--delete] | day-video-telegram <YYYY-MM-DD> --lang en|vi [--chat <id>] | day-video-posted <YYYY-MM-DD> --channel telegram-en|telegram-vi --ref <chat_id>/<message_id> | unmerge <pairs.json> [--apply] | unmerge --dangling [decisions.json] [--apply] | unmerge --dangling [decisions.json] --model-check [--confirm-llm] [--max-calls N] | unmerge --undo <batchId> [--canonical <id,...>] [--apply] | backfill-tags [--apply] | backfill-papers [--days N] | backfill-models [--since YYYY-MM-DD] [--csv <path>] | story-caption <item-id> --channel telegram|telegram-en [--apply]"
      );
  }
}

main().catch((error: unknown) =>
  fail(error instanceof Error ? error.message : String(error))
);
