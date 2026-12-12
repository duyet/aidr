import { reportPipelineException } from "../bugsink.js";
import { ensureExplain } from "../explain/step.js";
import {
  dispatchStoryNotifications,
  type NotifyChannelReason,
  summarizeNotifyReasons,
} from "../notify/index.js";
import { ensurePaperOfDay, previewPaperOfDay } from "../paper-of-day.js";
import { ensureRelated } from "../related/step.js";
import { recordStep } from "../run-stats.js";
import { sendDailyTldr } from "../subscribe/send.js";
import { sanitizeError } from "../telemetry-safe.js";
import {
  ensureDailyTldr,
  previewDailyTldr,
  summarizeTldrPreview,
} from "../tldr.js";
import {
  ensureWeeklyEdition,
  previewWeeklyEdition,
  summarizeWeeklyPreview,
} from "../weekly.js";
import { ensureWeeklyDigest } from "../weekly-digest.js";
import { llmStep, safeErrorMessage, safeStep } from "../workflow-step.js";
import { type IngestContext, TLDR_STEP } from "./context.js";
import { DRY_RUN_SKIP_REASON } from "./mode.js";

export type TldrPreviewSummary = ReturnType<typeof summarizeTldrPreview>;

/** Writes today's `tldr_snapshots` edition if it is due. A dry run builds
 * the same edition as a preview instead and leaves the live row alone. */
export async function generateTldr(ctx: IngestContext): Promise<{
  generated: boolean;
  tokens: number;
  preview?: TldrPreviewSummary;
}> {
  const { step, env, runId, steps } = ctx;
  if (ctx.mode.dryRun) return previewTldr(ctx);
  const stats = await llmStep(
    step,
    env,
    runId,
    "tldr",
    {
      generated: false,
      tokens: 0,
      reason: "tldr step failed",
    },
    async () => {
      try {
        return await ensureDailyTldr(env);
      } catch (error) {
        console.error("tldr step failed:", error);
        return {
          generated: false,
          tokens: 0,
          reason: sanitizeError(error)?.message ?? "tldr failed",
        };
      }
    },
    { config: TLDR_STEP }
  );
  const action = stats.generated
    ? "generated"
    : stats.kept
      ? "kept"
      : "skipped";
  recordStep(steps, "tldr", action, stats.reason);
  return stats;
}

/** Dry-run TL;DR: its own step name so a replay never mixes it with the
 * live `tldr` step's memoized result. */
async function previewTldr(ctx: IngestContext): Promise<{
  generated: boolean;
  tokens: number;
  preview?: TldrPreviewSummary;
}> {
  const { step, env, runId, steps } = ctx;
  const stats = await llmStep(
    step,
    env,
    runId,
    "tldr-preview",
    {
      generated: false,
      tokens: 0,
      kept: false,
      reason: "tldr preview failed",
      preview: undefined as TldrPreviewSummary | undefined,
    },
    async () => {
      try {
        const preview = await previewDailyTldr(env);
        return {
          generated: preview.generated,
          tokens: preview.tokens,
          reason: preview.reason,
          kept: preview.kept === true,
          preview:
            preview.generated || preview.kept
              ? summarizeTldrPreview(preview)
              : undefined,
        };
      } catch (error) {
        console.error("tldr preview failed:", error);
        return {
          generated: false,
          tokens: 0,
          kept: false,
          reason: sanitizeError(error)?.message ?? "tldr preview failed",
          preview: undefined,
        };
      }
    },
    { config: TLDR_STEP }
  );
  recordStep(
    steps,
    "tldr",
    stats.kept
      ? "kept"
      : stats.preview
        ? `preview: ${stats.preview.bullets} bullets`
        : "skipped",
    `dry run, live snapshot untouched: ${stats.reason}`
  );
  return { generated: false, tokens: stats.tokens, preview: stats.preview };
}

export type WeeklyPreviewSummary = NonNullable<
  ReturnType<typeof summarizeWeeklyPreview>
>;

/** Writes last week's `weekly_snapshots` edition once the week has closed.
 * A dry run builds it as a preview (`weekly-preview`) and writes nothing.
 * Never breaks the ingest run. */
export async function generateWeekly(ctx: IngestContext): Promise<{
  generated: boolean;
  tokens: number;
  preview?: WeeklyPreviewSummary;
}> {
  const { step, env, runId, steps } = ctx;
  const dry = ctx.mode.dryRun;
  const stats = await llmStep(
    step,
    env,
    runId,
    dry ? "weekly-preview" : "weekly",
    {
      generated: false,
      tokens: 0,
      reason: "weekly step failed",
      preview: null as WeeklyPreviewSummary | null,
    },
    async () => {
      try {
        if (dry) {
          const preview = await previewWeeklyEdition(env);
          return {
            generated: false,
            tokens: preview.tokens,
            reason: preview.reason,
            preview: summarizeWeeklyPreview(preview.edition),
          };
        }
        const result = await ensureWeeklyEdition(env);
        let reason = `${result.week}: ${result.reason}`;
        let generated = result.generated;
        let tokens = result.tokens;
        // The rolling digest for weekly subscribers shares the step's
        // budget: at most one LLM call per run, so it waits when the
        // ISO-week edition just attempted one (a failed call has 0 tokens).
        if (!result.llmCalled) {
          const digest = await ensureWeeklyDigest(env);
          reason += `; digest ${digest.endDate}: ${digest.reason}`;
          generated ||= digest.generated;
          tokens += digest.tokens;
        }
        return {
          generated,
          tokens,
          reason,
          preview: null as WeeklyPreviewSummary | null,
        };
      } catch (error) {
        console.error("weekly step failed:", error);
        return {
          generated: false,
          tokens: 0,
          reason: sanitizeError(error)?.message ?? "weekly failed",
          preview: null as WeeklyPreviewSummary | null,
        };
      }
    },
    { config: TLDR_STEP }
  );
  if (dry) {
    recordStep(
      steps,
      "weekly",
      stats.preview ? `preview: ${stats.preview.stories} stories` : "skipped",
      `dry run, live edition untouched: ${stats.reason}`
    );
    return {
      generated: false,
      tokens: stats.tokens,
      preview: stats.preview ?? undefined,
    };
  }
  recordStep(
    steps,
    "weekly",
    stats.generated ? "generated" : "skipped",
    stats.reason
  );
  return { generated: stats.generated, tokens: stats.tokens };
}

/** Writes the "More on this" rows of the stories published in the last 48
 *  hours (§10g). No LLM. A dry run builds the rows and writes nothing. Never
 *  breaks the ingest run. */
export async function generateRelated(ctx: IngestContext): Promise<void> {
  const { step, env, steps } = ctx;
  const dry = ctx.mode.dryRun;
  const from = steps.length;
  const stats = await safeStep(
    step,
    dry ? "related-preview" : "related",
    { checked: 0, rows: 0, reason: "related step failed" },
    async () => {
      try {
        return await ensureRelated(env, { dryRun: dry });
      } catch (error) {
        console.error("related step failed:", error);
        return {
          checked: 0,
          rows: 0,
          reason: /no such table/.test(String(error))
            ? "schema missing; apply migration 0092"
            : (sanitizeError(error)?.message ?? "related failed"),
        };
      }
    },
    { steps }
  );
  const interrupted = steps
    .slice(from)
    .some((s) => s.name === "related" && s.action === "interrupted");
  if (interrupted) return;
  recordStep(
    steps,
    "related",
    stats.checked > 0 ? "generated" : "skipped",
    dry ? `dry run, nothing written: ${stats.reason}` : stats.reason
  );
}

/** Writes prepared Explain text for the stories the TL;DR cites (§10f).
 *  A dry run builds and parses the first pairs and writes nothing. Never
 *  breaks the ingest run. */
export async function generateExplain(ctx: IngestContext): Promise<number> {
  const { step, env, runId, steps } = ctx;
  const dry = ctx.mode.dryRun;
  const stats = await llmStep(
    step,
    env,
    runId,
    dry ? "explain-preview" : "explain",
    { written: 0, tokens: 0, reason: "explain step failed" },
    async () => {
      try {
        const result = await ensureExplain(env, { dryRun: dry });
        const verdicts = (result.preview ?? [])
          .map((p) => `${p.item_id.slice(0, 8)}/${p.lang}=${p.verdict}`)
          .join(" ");
        return {
          written: result.written,
          tokens: result.tokens,
          reason: verdicts ? `${result.reason}: ${verdicts}` : result.reason,
        };
      } catch (error) {
        console.error("explain step failed:", error);
        return {
          written: 0,
          tokens: 0,
          reason: sanitizeError(error)?.message ?? "explain failed",
        };
      }
    },
    { config: TLDR_STEP }
  );
  recordStep(
    steps,
    "explain",
    stats.written > 0 ? "generated" : "skipped",
    dry ? `dry run, nothing written: ${stats.reason}` : stats.reason
  );
  return stats.tokens;
}

/** Picks and explains the paper of the day once its window has closed
 *  (§10e). A dry run previews the pick (`paper-preview`) and writes
 *  nothing. Never breaks the ingest run. */
export async function generatePaper(ctx: IngestContext): Promise<number> {
  const { step, env, runId, steps } = ctx;
  const dry = ctx.mode.dryRun;
  const stats = await llmStep(
    step,
    env,
    runId,
    dry ? "paper-preview" : "paper",
    { generated: false, tokens: 0, reason: "paper step failed" },
    async () => {
      try {
        if (dry) {
          const preview = await previewPaperOfDay(env);
          const pick = preview.preview;
          return {
            generated: false,
            tokens: preview.tokens,
            reason: pick
              ? `${preview.reason}: ${pick.item_id.slice(0, 8)} ${pick.title}`
              : preview.reason,
          };
        }
        const result = await ensurePaperOfDay(env);
        return {
          generated: result.generated,
          tokens: result.tokens,
          reason: `${result.date}: ${result.reason}`,
        };
      } catch (error) {
        console.error("paper step failed:", error);
        return {
          generated: false,
          tokens: 0,
          reason: sanitizeError(error)?.message ?? "paper failed",
        };
      }
    },
    { config: TLDR_STEP }
  );
  recordStep(
    steps,
    "paper",
    stats.generated ? "generated" : "skipped",
    dry ? `dry run, nothing written: ${stats.reason}` : stats.reason
  );
  return stats.tokens;
}

export async function sendEmailDigest(ctx: IngestContext): Promise<number> {
  const { step, env, steps } = ctx;
  if (ctx.mode.dryRun) {
    recordStep(steps, "email", "skipped", DRY_RUN_SKIP_REASON);
    return 0;
  }
  const result = await safeStep<{ sent: number; error?: string }>(
    step,
    "email-digest",
    { sent: 0 },
    async () => {
      try {
        return { sent: await sendDailyTldr(env) };
      } catch (error) {
        // Never let a digest-send failure break the ingest workflow, but do
        // not pass it off as "no subscribers" either: report it and record
        // the step as failed. Plain data, so the engine can memoize it.
        console.error("email-digest step failed:", error);
        await reportPipelineException(error, {
          step: "email-digest",
          kind: "exception",
        });
        return { sent: 0, error: safeErrorMessage(error) };
      }
    }
  );
  if (result.error) {
    recordStep(steps, "email", "failed", result.error);
    return 0;
  }
  const emailsSent = result.sent;
  recordStep(
    steps,
    "email",
    emailsSent === 0 ? "skipped" : `sent to ${emailsSent} subscribers`,
    emailsSent === 0 ? "no eligible subscribers this run" : undefined
  );
  return emailsSent;
}

/** `telegram: 3, slack: 1`, or `skipped` when nothing went out. */
export function notifyStepSummary(sent: Record<string, number>): string {
  const total = Object.values(sent).reduce((a, b) => a + b, 0);
  return total === 0
    ? "skipped"
    : Object.entries(sent)
        .map(([channel, n]) => `${channel}: ${n}`)
        .join(", ");
}

export async function notifyChannels(ctx: IngestContext): Promise<{
  sent: Record<string, number>;
  reasons: Record<string, NotifyChannelReason>;
}> {
  const { step, env, steps } = ctx;
  if (ctx.mode.dryRun) {
    recordStep(steps, "notify", "skipped", DRY_RUN_SKIP_REASON);
    return { sent: {}, reasons: {} };
  }
  const result = await safeStep(
    step,
    "notify",
    {
      sent: {} as Record<string, number>,
      reasons: {} as Record<string, NotifyChannelReason>,
    },
    async () => dispatchStoryNotifications(env),
    { rethrowErrors: true }
  );
  recordStep(
    steps,
    "notify",
    notifyStepSummary(result.sent),
    summarizeNotifyReasons(result.reasons)
  );
  return result;
}
