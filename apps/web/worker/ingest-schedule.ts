import {
  type IngestMode,
  ingestModePayload,
  isScheduledRun,
  LIVE_FULL_RUN,
} from "./ingest/mode.js";
import { sanitizeRunError } from "./telemetry-safe.js";
import { toEpochSeconds } from "./time.js";
import {
  type D1Runner,
  persistOpenedWorkflowRun,
  persistOpenedWorkflowRunVerified,
} from "./workflow-run.js";

/** Coalescing rules for news ingest triggers (GitHub Actions, admin POST,
 * Durable Object alarm). Kept free of `cloudflare:workers` so node tests
 * can import them. */

/** Minimum gap between `NEWS_INGEST.create()` calls. GitHub's 15-minute
 * watchdog and the 30-minute Durable Object alarm both hit the same
 * endpoint; without this, overlapping Workflow instances stack up and
 * starve. 25 minutes lets the 30-minute alarm through and still drops the
 * watchdog tick that lands 15 minutes after a start. */
export const INGEST_MIN_INTERVAL_MS = 25 * 60 * 1000;

/** Recurring Durable Object alarm interval. Not a Worker cron trigger —
 * DO alarms do not count against the Free-plan 5-cron cap. */
export const INGEST_ALARM_INTERVAL_MS = 30 * 60 * 1000;

/** First alarm after a cold arm (deploy / first public hit) so the
 * loop starts without waiting a full interval. */
export const INGEST_ALARM_ARM_DELAY_MS = 15_000;

export const INGEST_SCHEDULER_NAME = "default";

/** True when `INGEST_SCHEDULER_PAUSED` is "true", "1" or "on". A paused
 * scheduler deletes its alarm and refuses every start, forced ones too, so
 * a Worker that must stop publishing (an old account during a cutover) can
 * be stopped with a var or secret instead of a code change. */
export function isSchedulerPaused(env: {
  INGEST_SCHEDULER_PAUSED?: string;
}): boolean {
  const flag = (env.INGEST_SCHEDULER_PAUSED ?? "").trim().toLowerCase();
  return flag === "true" || flag === "1" || flag === "on";
}

const MARK_STARTED_ATTEMPTS = 3;

export interface IngestTickResult {
  id: string | null;
  skipped: boolean;
  reason?: string;
}

export interface IngestTickOpts {
  force?: boolean;
  /** False for a dry or partial run: it is gated by the coalesce window
   *  like any trigger, but never counts as the last started run and never
   *  pushes the 30-minute alarm back. Defaults to true. */
  scheduled?: boolean;
}

export interface IngestTriggerOpts {
  force?: boolean;
  mode?: IngestMode;
}

/** RPC surface of `NewsIngestScheduler`. Declared here so admin handlers
 * can call it without importing `cloudflare:workers`.
 *
 * HTTP ingest persists `workflow_runs` on the Worker D1 binding (the one
 * `/api/system` reads) **before** `NEWS_INGEST.create({ id })` in this
 * isolate. The Durable Object only gates the 25-minute coalesce and
 * records last-started — it must not be the create() path, because a
 * Workflow id is not a `workflow_runs` row. */
export interface IngestSchedulerRpc {
  tick(opts?: IngestTickOpts): Promise<IngestTickResult>;
  canStart(opts?: IngestTickOpts): Promise<IngestTickResult>;
  startInstance(id: string): Promise<IngestTickResult>;
  markStarted(id: string): Promise<void>;
  releaseStart(): Promise<void>;
  ensureArmed(): Promise<void>;
}

function schedulerStub(ns: DurableObjectNamespace): IngestSchedulerRpc {
  return ns.get(
    ns.idFromName(INGEST_SCHEDULER_NAME)
  ) as unknown as IngestSchedulerRpc;
}

export async function tickIngest(
  env: {
    DB?: D1Runner;
    NEWS_INGEST: Workflow;
    NEWS_INGEST_SCHEDULER?: DurableObjectNamespace;
  },
  opts: IngestTriggerOpts = {}
): Promise<IngestTickResult> {
  const mode = opts.mode ?? LIVE_FULL_RUN;
  const scheduled = isScheduledRun(mode);
  if (env.NEWS_INGEST_SCHEDULER) {
    const stub = schedulerStub(env.NEWS_INGEST_SCHEDULER);
    // Fail closed on gate errors — do not swallow into skipped:false
    // (that would bypass the 25-minute coalesce during a DO outage).
    const gate = await stub.canStart(
      scheduled ? { force: opts.force } : { force: opts.force, scheduled }
    );
    if (gate.skipped) return gate;
    return startCreatedIngest(env, mode, scheduled ? stub : undefined);
  }
  return startCreatedIngest(env, mode);
}

/** Choose the instance id, persist+verify `workflow_runs` as lastRun,
 * then `create({ id })` from this Worker. POST `{id}` is this uuid.
 * create() / markStarted failures throw so the admin route is non-2xx —
 * never return a persisted id as HTTP 200 when the Workflow did not
 * start or the coalesce clock was not updated. */
async function startCreatedIngest(
  env: {
    DB?: D1Runner;
    NEWS_INGEST: Workflow;
  },
  mode: IngestMode,
  stub?: Pick<IngestSchedulerRpc, "markStarted" | "releaseStart">
): Promise<IngestTickResult> {
  const id = crypto.randomUUID();
  const result: IngestTickResult = { id, skipped: false };
  await persistCreatedIngestRunVerified(env.DB, result);
  const params = ingestModePayload(mode);
  try {
    // A normal run keeps the bare `create({ id })` shape.
    await env.NEWS_INGEST.create(params ? { id, params } : { id });
  } catch (error) {
    await closeFailedCreate(env.DB, id, error);
    await stub?.releaseStart().catch((releaseError) => {
      console.error("ingest scheduler releaseStart failed:", releaseError);
    });
    throw error;
  }
  if (stub) {
    await markStartedOrThrow(stub, id);
  }
  return result;
}

async function markStartedOrThrow(
  stub: Pick<IngestSchedulerRpc, "markStarted">,
  id: string
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MARK_STARTED_ATTEMPTS; attempt++) {
    try {
      await stub.markStarted(id);
      return;
    } catch (error) {
      lastError = error;
      console.error(
        `ingest scheduler markStarted failed (attempt ${attempt}):`,
        error
      );
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("ingest scheduler markStarted failed");
}

/** A run row whose `create()` rejected never gets a Workflow to close it,
 * so close it here. Otherwise `previousRunStillOpen` blocks every tick
 * until `INGEST_OPEN_RUN_MAX_MS`. */
export async function closeFailedCreate(
  db: D1Runner | undefined,
  id: string,
  error: unknown
): Promise<void> {
  if (!db) return;
  const message = error instanceof Error ? error.message : String(error);
  try {
    // Only set `error`: the row keeps its started_at and stats (mode), which
    // is what `blockedByOpenRun` and the run history read.
    await db
      .prepare("UPDATE workflow_runs SET error = ? WHERE id = ?")
      .bind(sanitizeRunError(`create failed: ${message}`), id)
      .run();
  } catch (closeError) {
    console.error("create failure d1 close failed:", closeError);
  }
}

/** Best-effort upsert after the Durable Object alarm `create()`. HTTP
 * ingest uses `persistCreatedIngestRunVerified` instead. */
export async function persistCreatedIngestRun(
  db: D1Runner | undefined,
  result: IngestTickResult
): Promise<void> {
  if (result.skipped || !result.id) return;
  await persistOpenedWorkflowRun(
    db,
    result.id,
    toEpochSeconds(Date.now()),
    "create"
  );
}

/** Must succeed before `create()` / POST 2xx. Throws if D1 is unbound or
 * lastRun (`ORDER BY` epoch-normalized `started_at` DESC, `id` DESC
 * LIMIT 1) is not this id. */
export async function persistCreatedIngestRunVerified(
  db: D1Runner | undefined,
  result: IngestTickResult
): Promise<void> {
  if (result.skipped || !result.id) return;
  if (!db) {
    throw new Error("workflow_runs persist requires DB");
  }
  await persistOpenedWorkflowRunVerified(
    db,
    result.id,
    toEpochSeconds(Date.now()),
    "create"
  );
}

export async function ensureIngestAlarm(env: {
  NEWS_INGEST_SCHEDULER?: DurableObjectNamespace;
}): Promise<void> {
  if (!env.NEWS_INGEST_SCHEDULER) return;
  await schedulerStub(env.NEWS_INGEST_SCHEDULER).ensureArmed();
}

/** How long an unclosed run (finished_at still equal to started_at) blocks
 * the next start. Longer than the alarm so a slow run is not overlapped,
 * and short enough that a crashed row cannot stall collection all day. */
export const INGEST_OPEN_RUN_MAX_MS = 90 * 60 * 1000;

/** True when the latest real run is still open and young enough to wait for. */
export function blockedByOpenRun(
  startedAt: number | null,
  finishedAt: number | null,
  nowMs: number,
  error: string | null = null
): boolean {
  if (error) return false;
  if (startedAt == null || finishedAt == null) return false;
  const startSec = toEpochSeconds(startedAt);
  const endSec = toEpochSeconds(finishedAt);
  if (!Number.isFinite(startSec) || startSec !== endSec) return false;
  return nowMs - startSec * 1000 < INGEST_OPEN_RUN_MAX_MS;
}

export function shouldSkipIngest(
  lastStartedAt: number | null | undefined,
  now: number,
  opts: IngestTickOpts = {}
): boolean {
  if (opts.force) return false;
  if (lastStartedAt == null) return false;
  return now - lastStartedAt < INGEST_MIN_INTERVAL_MS;
}

export function nextAlarmAt(now: number): number {
  return now + INGEST_ALARM_INTERVAL_MS;
}

export function armAlarmAt(now: number): number {
  return now + INGEST_ALARM_ARM_DELAY_MS;
}
