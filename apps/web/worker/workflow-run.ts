import { nn } from "./d1-bind.js";
import {
  buildRunStats,
  type RunStats,
  serializeRunStats,
} from "./run-stats.js";
import { sanitizeRunError, sanitizeRunStatsJson } from "./telemetry-safe.js";

export const UPSERT_WORKFLOW_RUN_SQL = `INSERT INTO workflow_runs (id, started_at, finished_at, items_fetched, items_new, error, stats)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  started_at = excluded.started_at,
  finished_at = excluded.finished_at,
  items_fetched = excluded.items_fetched,
  items_new = excluded.items_new,
  error = excluded.error,
  stats = excluded.stats`;

export const WORKFLOW_RUN_STARTED_AT_ORDER_SQL =
  "CASE WHEN started_at > 1000000000000 THEN started_at / 1000 ELSE started_at END";

export const NOT_DRY_RUN_SQL = `(stats IS NULL OR stats NOT LIKE '%"mode":"dry-run"%')`;

export const SELECT_LATEST_WORKFLOW_RUN_ID_SQL = `SELECT id FROM workflow_runs ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC LIMIT 1`;

export const SELECT_RECENT_WORKFLOW_RUNS_SQL = `SELECT * FROM workflow_runs ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC LIMIT 10`;

export const WORKFLOW_RUN_RETENTION_DAYS = 90;

export async function pruneWorkflowRuns(
  db: D1Runner,
  nowMs = Date.now()
): Promise<void> {
  try {
    await db
      .prepare(
        `DELETE FROM workflow_runs WHERE ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} < ?`
      )
      .bind(
        Math.floor((nowMs - WORKFLOW_RUN_RETENTION_DAYS * 86_400_000) / 1000)
      )
      .run();
  } catch (error) {
    console.error("workflow_runs retention delete failed:", error);
  }
}

const PERSIST_ATTEMPTS = 3;

export interface WorkflowRunRecord {
  id: string;
  startedAt: number;
  finishedAt: number;
  itemsFetched: number;
  itemsNew: number;
  error: string | null;
  statsJson: string;
}

interface D1BoundStatement {
  run: () => Promise<unknown>;
  first: <T>() => Promise<T | null>;
  all?: () => Promise<{ results?: unknown[] } | unknown>;
}

export interface D1PreparedStatement {
  bind: (...args: unknown[]) => D1BoundStatement;
  first?: <T>() => Promise<T | null>;
  run?: () => Promise<unknown>;
  all?: () => Promise<{ results?: unknown[] } | unknown>;
}

export interface D1Runner {
  prepare: (sql: string) => D1PreparedStatement;
  withSession?: (constraint: string) => D1Runner;
}

function d1RunFailed(result: unknown): boolean {
  return (
    !!result &&
    typeof result === "object" &&
    "success" in result &&
    (result as { success: unknown }).success === false
  );
}

function d1DidNotWrite(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const meta = (
    result as { meta?: { changes?: unknown; rows_written?: unknown } }
  ).meta;
  if (!meta) return false;
  const written =
    typeof meta.changes === "number"
      ? meta.changes
      : typeof meta.rows_written === "number"
        ? meta.rows_written
        : null;
  return written !== null && written < 1;
}

function d1RowId(result: unknown): string | undefined {
  if (!result || typeof result !== "object") return undefined;
  const rec = result as { id?: unknown; results?: unknown[] };
  if (typeof rec.id === "string" && rec.id.length > 0) return rec.id;
  const row = Array.isArray(rec.results) ? rec.results[0] : undefined;
  if (
    row &&
    typeof row === "object" &&
    typeof (row as { id?: unknown }).id === "string"
  ) {
    const id = (row as { id: string }).id;
    if (id.length > 0) return id;
  }
  return undefined;
}

function d1Session(db: D1Runner): D1Runner {
  if (typeof db.withSession === "function") {
    return db.withSession("first-primary");
  }
  return db;
}

async function d1Batch(
  db: D1Runner,
  statements: unknown[]
): Promise<unknown[] | undefined> {
  const runner = db as {
    batch?: (stmts: unknown[]) => Promise<unknown>;
  };
  if (typeof runner.batch !== "function") return undefined;
  const result = await runner.batch(statements);
  return Array.isArray(result) ? result : undefined;
}

export async function persistWorkflowRun(
  db: D1Runner,
  row: WorkflowRunRecord
): Promise<void> {
  const result = await boundUpsert(db, row).run();
  assertWriteOk(result);
}

type OpenedRunStepName = "create" | "open-run";

export function openedWorkflowRun(
  id: string,
  startedAt: number,
  stepName: OpenedRunStepName,
  extra: Pick<RunStats, "mode" | "selectedSteps"> = {}
): WorkflowRunRecord {
  return {
    id,
    startedAt,
    finishedAt: startedAt,
    itemsFetched: 0,
    itemsNew: 0,
    error: null,
    statsJson: serializeRunStats(
      buildRunStats({
        ...extra,
        steps: [{ name: stepName, action: "started" }],
      })
    ),
  };
}

export async function persistOpenedWorkflowRun(
  db: D1Runner | undefined,
  id: string | null | undefined,
  startedAt: number,
  stepName: OpenedRunStepName,
  extra?: Pick<RunStats, "mode" | "selectedSteps">
): Promise<void> {
  if (!db || !id) return;
  try {
    await persistWorkflowRun(
      db,
      openedWorkflowRun(id, startedAt, stepName, extra)
    );
  } catch (error) {
    console.error(`${stepName} d1 failed:`, error);
  }
}

function boundUpsert(db: D1Runner, row: WorkflowRunRecord): D1BoundStatement {
  return db
    .prepare(UPSERT_WORKFLOW_RUN_SQL)
    .bind(
      nn(row.id),
      nn(row.startedAt),
      nn(row.finishedAt),
      nn(row.itemsFetched),
      nn(row.itemsNew),
      nn(sanitizeRunError(row.error)),
      nn(sanitizeRunStatsJson(row.statsJson))
    );
}

async function readLatestWorkflowRunId(
  db: D1Runner
): Promise<string | undefined> {
  const stmt = db.prepare(SELECT_LATEST_WORKFLOW_RUN_ID_SQL);
  if (typeof stmt.all === "function") {
    const id = d1RowId(await stmt.all());
    if (id) return id;
  }
  if (typeof stmt.first === "function") {
    const id = d1RowId(await stmt.first<{ id: string }>());
    if (id) return id;
  }
  if (typeof stmt.run === "function") {
    const id = d1RowId(await stmt.run());
    if (id) return id;
  }
  return d1RowId(await stmt.bind().first<{ id: string }>());
}

function assertWriteOk(result: unknown): void {
  if (d1RunFailed(result)) {
    throw new Error("workflow_runs upsert returned success=false");
  }
  if (d1DidNotWrite(result)) {
    throw new Error("workflow_runs upsert wrote 0 rows");
  }
}

function assertLastRun(latestId: string | undefined, id: string): void {
  if (latestId !== id) {
    throw new Error(
      `workflow_runs lastRun is ${latestId ?? "null"} after persist ${id}`
    );
  }
}

async function persistAndConfirmLastRun(
  db: D1Runner,
  row: WorkflowRunRecord
): Promise<void> {
  const upsert = boundUpsert(db, row);
  let wrote = false;
  if (typeof (db as { batch?: unknown }).batch === "function") {
    try {
      const batched = await d1Batch(db, [
        upsert,
        db.prepare(SELECT_LATEST_WORKFLOW_RUN_ID_SQL),
      ]);
      if (batched && batched.length >= 2) {
        assertWriteOk(batched[0]);
        wrote = true;
        if (d1RowId(batched[1]) === row.id) return;
      }
    } catch (error) {
      console.error("create d1 batch failed:", error);
    }
  }
  if (!wrote) {
    assertWriteOk(await upsert.run());
  }
  assertLastRun(await readLatestWorkflowRunId(db), row.id);
}

export async function persistOpenedWorkflowRunVerified(
  db: D1Runner,
  id: string,
  startedAt: number,
  stepName: OpenedRunStepName
): Promise<void> {
  const row = openedWorkflowRun(id, startedAt, stepName);
  const session = d1Session(db);
  let lastError: unknown;
  for (let attempt = 1; attempt <= PERSIST_ATTEMPTS; attempt++) {
    try {
      await persistAndConfirmLastRun(session, row);
      return;
    } catch (error) {
      lastError = error;
      console.error(`${stepName} d1 failed (attempt ${attempt}):`, error);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`${stepName} d1 failed`);
}

export function jsonMap<K extends string, V>(
  value: Map<K, V> | [K, V][] | Record<string, V> | null | undefined
): Map<K, V> {
  if (value instanceof Map) return value;
  if (Array.isArray(value)) return new Map(value);
  if (value && typeof value === "object") {
    return new Map(Object.entries(value) as [K, V][]);
  }
  return new Map();
}

export function mapEntries<K, V>(map: Map<K, V>): [K, V][] {
  return [...map.entries()];
}

export function ingestRunId(event: { instanceId?: string }): string {
  if (typeof event.instanceId === "string" && event.instanceId.length > 0) {
    return event.instanceId;
  }
  return crypto.randomUUID();
}
