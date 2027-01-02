import type { RunStepInfo } from "../run-stats.js";

export const PIPELINE_STEPS = [
  "fetch",
  "dedupe",
  "score",
  "translate",
  "write",
  "backfill-content",
  "backfill-translate",
  "backfill-en-summary",
  "summary-lengths",
  "summary-lengths-preview",
  "backfill-score",
  "qa-translations",
  "inbound-email",
  "review-suggestions",
  "review-submissions",
  "freshness",
  "semantic-index",
  "tldr",
  "story-cards",
  "story-cards-preview",
  "explain",
  "related",
  "weekly",
  "papers",
  "paper-dossier",
  "paper",
  "day-card",
  "email",
  "notify",
  "push",
  "indexnow",
  "paper-deck",
] as const;

type PipelineStep = (typeof PIPELINE_STEPS)[number];

const FRESH_ITEM_CHAIN: readonly PipelineStep[] = [
  "fetch",
  "dedupe",
  "score",
  "translate",
  "write",
];

export const DRY_RUN_SKIP_REASON = "dry run: no email or telegram";
export const NOT_SELECTED_REASON = "not selected";

export interface IngestMode {
  dryRun: boolean;
  steps: PipelineStep[] | null;
}

export const LIVE_FULL_RUN: IngestMode = { dryRun: false, steps: null };

const STEP_SET = new Set<string>(PIPELINE_STEPS);

export function isPipelineStep(value: unknown): value is PipelineStep {
  return typeof value === "string" && STEP_SET.has(value);
}

type ParsedIngestMode =
  { ok: true; mode: IngestMode } | { ok: false; error: string };

export function validateIngestMode(input: {
  dryRun?: unknown;
  steps?: unknown;
}): ParsedIngestMode {
  if (input.dryRun !== undefined && typeof input.dryRun !== "boolean") {
    return { ok: false, error: "dryRun must be a boolean" };
  }
  let steps: PipelineStep[] | null = null;
  if (input.steps !== undefined && input.steps !== null) {
    const requested: unknown = input.steps;
    if (!Array.isArray(requested) || requested.length === 0) {
      return { ok: false, error: "steps must be a non-empty array" };
    }
    const unknown = requested.filter((s) => !isPipelineStep(s));
    if (unknown.length > 0) {
      return {
        ok: false,
        error: `unknown steps: ${unknown.map(String).join(", ")} (valid: ${PIPELINE_STEPS.join(", ")})`,
      };
    }
    steps = PIPELINE_STEPS.filter((s) => requested.includes(s));
  }
  return { ok: true, mode: { dryRun: input.dryRun === true, steps } };
}

export function ingestModeFromPayload(payload: unknown): IngestMode {
  if (!payload || typeof payload !== "object") return LIVE_FULL_RUN;
  const record = payload as { dryRun?: unknown; steps?: unknown };
  const dryRun = record.dryRun === true;
  if (!Array.isArray(record.steps)) return { dryRun, steps: null };
  const steps = PIPELINE_STEPS.filter((s) =>
    (record.steps as unknown[]).includes(s)
  );
  return { dryRun, steps };
}

export function ingestModePayload(
  mode: IngestMode
): { dryRun?: true; steps?: PipelineStep[] } | undefined {
  if (!mode.dryRun && !mode.steps) return undefined;
  return {
    ...(mode.dryRun ? { dryRun: true as const } : {}),
    ...(mode.steps ? { steps: mode.steps } : {}),
  };
}

export function isScheduledRun(mode: IngestMode): boolean {
  return !mode.dryRun && !mode.steps;
}

function stepSkipReason(mode: IngestMode, name: PipelineStep): string | null {
  if (!mode.steps) return null;
  if (!mode.steps.includes(name)) return NOT_SELECTED_REASON;
  const at = FRESH_ITEM_CHAIN.indexOf(name);
  if (at > 0) {
    const missing = FRESH_ITEM_CHAIN.slice(0, at).filter(
      (s) => !mode.steps?.includes(s)
    );
    if (missing.length > 0) return `needs ${missing.join(", ")}`;
  }
  return null;
}

export function ingestModeStats(mode: IngestMode): {
  mode?: "dry-run";
  selectedSteps?: PipelineStep[];
} {
  return {
    ...(mode.dryRun ? { mode: "dry-run" as const } : {}),
    ...(mode.steps ? { selectedSteps: mode.steps } : {}),
  };
}

export function skipUnselectedStep(
  ctx: { mode: IngestMode; steps: RunStepInfo[] },
  name: PipelineStep
): boolean {
  const reason = stepSkipReason(ctx.mode, name);
  if (reason === null) return false;
  ctx.steps.push({ name, action: "skipped", reason });
  return true;
}

export function runChainStep(
  ctx: { mode: IngestMode; steps: RunStepInfo[] },
  name: PipelineStep
): boolean {
  if (!skipUnselectedStep(ctx, name)) return true;
  const at = FRESH_ITEM_CHAIN.indexOf(name);
  for (const later of FRESH_ITEM_CHAIN.slice(at + 1)) {
    skipUnselectedStep(ctx, later);
  }
  return false;
}
