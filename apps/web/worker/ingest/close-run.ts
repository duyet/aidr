import type { WorkflowStep } from "cloudflare:workers";
import {
  type D1Runner,
  persistWorkflowRun,
  type WorkflowRunRecord,
} from "../workflow-run.js";
import { safeStep } from "../workflow-step.js";
import { CLOSE_RUN_STEP } from "./context.js";

/**
 * Writes the finished run's row once. The step waits out a D1 overload between
 * its retries. The plain write covers only a step the engine could not finish,
 * so a normal run no longer writes the same row twice in a row.
 */
export async function closeRun(
  step: WorkflowStep,
  db: D1Runner,
  row: WorkflowRunRecord
): Promise<void> {
  const saved = await safeStep(
    step,
    "close-run",
    false,
    async () => {
      await persistWorkflowRun(db, row);
      return true;
    },
    { config: CLOSE_RUN_STEP }
  );
  if (saved) return;
  try {
    await persistWorkflowRun(db, row);
  } catch (error) {
    console.error("close-run d1 failed:", error);
  }
}
