import { parseArchiveDate } from "../../../src/lib/day-archive.js";
import { setLlmCallLogger, withLlmCallContext } from "../../llm/call-log.js";
import {
  createD1LlmCallLogger,
  flushLlmCallWrites,
} from "../../llm-call-log.js";
import {
  previewDailyTldr,
  regenerateDailyTldr,
  type TldrPreview,
  type TldrRegenerateResult,
  tldrSnapshotDate,
} from "../../tldr.js";
import type { Env } from "../../types.js";
import { type HandlerError, operationRunId, writeAudit } from "./common.js";

/**
 * The TL;DR a run would publish from current data, without writing
 * `tldr_snapshots` and without sending anything. LLM attempts are logged
 * under a `tldr-preview-…` operation id (never an ingest run id).
 */
export async function previewTldr(
  env: Env
): Promise<TldrPreview & { operationId: string }> {
  const operationId = operationRunId("tldr-preview");
  setLlmCallLogger(createD1LlmCallLogger(env));
  try {
    const result = await withLlmCallContext(operationId, () =>
      previewDailyTldr(env)
    );
    return { ...result, operationId };
  } finally {
    await flushLlmCallWrites();
  }
}

const TLDR_REGENERATE_MAX_DAYS = 14;

/**
 * Rebuilds the TL;DR row for `date` (default today, ICT) through
 * `regenerateDailyTldr`: written only when it is a model digest, otherwise
 * the stored row is left as it was. `dryRun` writes nothing. Never sends
 * email, Telegram or Facebook; those read the current local day's row on
 * their own schedule. LLM attempts are logged under a `tldr-…` operation id.
 */
export async function regenerateTldr(
  env: Env,
  input: { date?: unknown; dryRun?: unknown } = {}
): Promise<(TldrRegenerateResult & { operationId: string }) | HandlerError> {
  const nowMs = Date.now();
  const today = tldrSnapshotDate(nowMs);
  const oldest = tldrSnapshotDate(
    nowMs - TLDR_REGENERATE_MAX_DAYS * 86_400_000
  );
  const date =
    input.date === undefined ? today : parseArchiveDate(input.date, nowMs);
  if (!date) {
    return {
      error: `date must be a YYYY-MM-DD day no later than today (${today})`,
      status: 400,
    };
  }
  if (date < oldest) {
    return {
      error: `date must be within the last ${TLDR_REGENERATE_MAX_DAYS} days (${oldest} or later)`,
      status: 400,
    };
  }
  if (input.dryRun !== undefined && typeof input.dryRun !== "boolean") {
    return { error: "dryRun must be a boolean", status: 400 };
  }
  const dryRun = input.dryRun === true;

  const operationId = operationRunId("tldr");
  // Keep the sink unscoped; the explicit context below carries this id.
  setLlmCallLogger(createD1LlmCallLogger(env));
  try {
    const result = await withLlmCallContext(operationId, () =>
      regenerateDailyTldr(env, date, { dryRun })
    );
    if (!dryRun) {
      await writeAudit(env, "tldr.regenerate", `${date}: ${result.reason}`);
    }
    return { ...result, operationId };
  } finally {
    await flushLlmCallWrites();
  }
}
