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

export const INGEST_MIN_INTERVAL_MS = 25 * 60 * 1000;

export const INGEST_ALARM_INTERVAL_MS = 30 * 60 * 1000;

export const INGEST_ALARM_ARM_DELAY_MS = 15_000;

export const INGEST_SCHEDULER_NAME = "default";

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
  scheduled?: boolean;
}

interface IngestTriggerOpts {
  force?: boolean;
  mode?: IngestMode;
}

interface IngestSchedulerRpc {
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
    const gate = await stub.canStart(
      scheduled ? { force: opts.force } : { force: opts.force, scheduled }
    );
    if (gate.skipped) return gate;
    return startCreatedIngest(env, mode, scheduled ? stub : undefined);
  }
  return startCreatedIngest(env, mode);
}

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

export async function closeFailedCreate(
  db: D1Runner | undefined,
  id: string,
  error: unknown
): Promise<void> {
  if (!db) return;
  const message = error instanceof Error ? error.message : String(error);
  try {
    await db
      .prepare("UPDATE workflow_runs SET error = ? WHERE id = ?")
      .bind(sanitizeRunError(`create failed: ${message}`), id)
      .run();
  } catch (closeError) {
    console.error("create failure d1 close failed:", closeError);
  }
}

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

export const INGEST_OPEN_RUN_MAX_MS = 90 * 60 * 1000;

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
