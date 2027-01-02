import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import type { Lang } from "../src/lib/types.js";
import { bindSentry, reportPipelineException } from "./bugsink.js";
import type { ClusterGateTally } from "./cluster-gate.js";
import type { ClusterRefTally } from "./cluster-refs.js";
import { runHealthCheck } from "./health.js";
import { announceContentChange } from "./ingest/announce-content.js";
import { backfillContent } from "./ingest/backfill.js";
import { backfillEnSummaries } from "./ingest/backfill-en-summary.js";
import { backfillScores } from "./ingest/backfill-score.js";
import { backfillTranslations } from "./ingest/backfill-translate.js";
import { closeRun } from "./ingest/close-run.js";
import type { IngestContext, NewRow } from "./ingest/context.js";
import { prerenderDayCards } from "./ingest/day-card.js";
import { dedupeNewRows } from "./ingest/dedupe.js";
import { dispatchImageRenders } from "./ingest/dispatch-images.js";
import { enrichNewRows } from "./ingest/enrich.js";
import { fetchSources, loadSources, seedSourceHealth } from "./ingest/fetch.js";
import { freshnessCheck } from "./ingest/freshness.js";
import { processInboundEmail } from "./ingest/inbound-email.js";
import { submitIndexNow } from "./ingest/indexnow.js";
import { planMerges } from "./ingest/merge.js";
import {
  ingestModeFromPayload,
  ingestModeStats,
  runChainStep,
  skipUnselectedStep,
} from "./ingest/mode.js";
import { collectModelReleases } from "./ingest/model-releases.js";
import { generatePaperDecks } from "./ingest/paper-deck.js";
import { collectPaperDossiers } from "./ingest/paper-dossier.js";
import { collectPaperCatalog } from "./ingest/papers.js";
import {
  generateExplain,
  generatePaper,
  generateRelated,
  generateTldr,
  generateWeekly,
  notifyChannels,
  sendEmailDigest,
  type TldrPreviewSummary,
  type WeeklyPreviewSummary,
} from "./ingest/publish.js";
import {
  qaTranslations,
  reviewSubmissions,
  reviewSuggestions,
} from "./ingest/reviews.js";
import { scoreNewRows, tallyScored } from "./ingest/score.js";
import { indexStoryVectors } from "./ingest/semantic-index.js";
import {
  carrySourceStreaks,
  resolveSkipReasons,
  tallySourceOutcomes,
} from "./ingest/source-health.js";
import { learnTopics, normalizeNewRowTopics } from "./ingest/topics.js";
import {
  selectPublishedRows,
  translatePublishedRows,
} from "./ingest/translate.js";
import { writeItems } from "./ingest/write.js";
import { setLlmCallLogger, withLlmCallContext } from "./llm/call-log.js";
import { createD1LlmCallLogger, pruneLlmCalls } from "./llm-call-log.js";
import type { NotifyChannelReason } from "./notify/index.js";
import { pushStep } from "./push/jobs.js";
import { pruneSubscribeAttempts } from "./rate-limit.js";
import { pruneReaderReports } from "./reader-reports.js";
import { dispatchEditionReview } from "./review-agent/dispatch.js";
import {
  buildRunStats,
  type RunStepInfo,
  recordStep,
  serializeRunStats,
} from "./run-stats.js";
import { pruneSemantic } from "./semantic/usage.js";
import type { SourceRunHealth } from "./source-health.js";
import { generateStoryCards } from "./story-cards/step.js";
import { generateSummaryLengths } from "./summary-lengths/step.js";
import { sanitizeError } from "./telemetry-safe.js";
import { toEpochSeconds } from "./time.js";
import {
  mergeViEnglish,
  tallyViEnglish,
  type ViEnglishTally,
} from "./translation-english.js";
import type { Env } from "./types.js";
import {
  ingestRunId,
  persistOpenedWorkflowRun,
  pruneWorkflowRuns,
} from "./workflow-run.js";
import { safeStep } from "./workflow-step.js";

export class NewsIngestWorkflow extends WorkflowEntrypoint<Env> {
  async run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
    bindSentry(this.env);
    const runId = ingestRunId(event);
    return withLlmCallContext(runId, () =>
      this.runInternal(event, step, runId)
    );
  }

  private async runInternal(
    event: WorkflowEvent<unknown>,
    step: WorkflowStep,
    runId: string
  ) {
    let itemsFetched = 0;
    let itemsNew = 0;
    let runError: string | null = null;
    const bySource: Record<string, number> = {};
    let merged = 0;
    let published = 0;
    let rejected = 0;
    let scoreAndTranslateTokens = 0;
    let backfilledSummaries = 0;
    let backfilledTranslations = 0;
    let backfillTranslateTokens = 0;
    let viEnglish: ViEnglishTally = {};
    let clusterGate: ClusterGateTally = {};
    let clusterRefs: ClusterRefTally = {};
    let liveTranslateDown = false;
    let publishedRows: NewRow[] = [];
    const rewritten: Record<Lang, string[]> = { en: [], vi: [] };
    let qaRated = 0;
    let qaAdjusted = 0;
    let qaTokens = 0;
    let suggestionsReviewed = 0;
    let suggestionsTokens = 0;
    let submissionsReviewed = 0;
    let submissionsTokens = 0;
    let tldrGenerated = false;
    let tldrTokens = 0;
    let storyCardTokens = 0;
    let weeklyTokens = 0;
    let weeklyPreview: WeeklyPreviewSummary | undefined;
    let explainTokens = 0;
    let paperTokens = 0;
    let paperDeckTokens = 0;
    let dossierSubrequests = 0;
    let emailsSent = 0;
    let notified: Record<string, number> = {};
    let notifyReason: Record<string, NotifyChannelReason> = {};
    const steps: RunStepInfo[] = [];
    const sourceHealth: Record<string, SourceRunHealth> = {};
    const mode = ingestModeFromPayload(event.payload);
    const ctx: IngestContext = { step, env: this.env, runId, steps, mode };
    let sourceHealthComplete = false;
    let tldrPreview: TldrPreviewSummary | undefined;

    const startedAt = toEpochSeconds(
      event.timestamp instanceof Date ? event.timestamp.getTime() : Date.now()
    );
    await persistOpenedWorkflowRun(
      this.env.DB,
      runId,
      startedAt,
      "open-run",
      ingestModeStats(mode)
    );

    setLlmCallLogger(createD1LlmCallLogger(this.env, runId));

    await step.do("open-run", async () => {
      await persistOpenedWorkflowRun(
        this.env.DB,
        runId,
        startedAt,
        "open-run",
        ingestModeStats(mode)
      );
      return { id: runId, startedAt };
    });

    await pruneLlmCalls(this.env);
    await pruneSubscribeAttempts(this.env.DB);
    await pruneReaderReports(this.env.DB);
    await pruneWorkflowRuns(this.env.DB);
    await pruneSemantic(this.env.DB);

    const ingestFreshItems = async (): Promise<{
      itemsFetched: number;
      itemsNew: number;
      merged: number;
      published: number;
      rejected: number;
      tokens: number;
      sourceHealthComplete: boolean;
      viEnglish: ViEnglishTally;
      clusterGate: ClusterGateTally;
      clusterRefs: ClusterRefTally;
      translateDown: boolean;
      writtenRows: NewRow[];
    }> => {
      const result = {
        itemsFetched: 0,
        itemsNew: 0,
        merged: 0,
        published: 0,
        rejected: 0,
        tokens: 0,
        sourceHealthComplete: false,
        viEnglish: {} as ViEnglishTally,
        clusterGate: {} as ClusterGateTally,
        clusterRefs: {} as ClusterRefTally,
        translateDown: false,
        writtenRows: [] as NewRow[],
      };

      const sources = await loadSources(ctx);
      seedSourceHealth(sourceHealth, sources);
      const fetched = await fetchSources(ctx, sources, sourceHealth, bySource);
      result.itemsFetched = fetched.itemsFetched;
      if (!runChainStep(ctx, "dedupe")) return result;

      const dedupedRows = await dedupeNewRows(
        ctx,
        fetched.fetchedBySource,
        sources,
        fetched.itemsFetched
      );
      result.itemsNew = dedupedRows.length;
      const newRows = await enrichNewRows(ctx, dedupedRows);
      if (!runChainStep(ctx, "score")) return result;

      const scored = await scoreNewRows(ctx, newRows);
      tallyScored(sourceHealth, newRows, scored);

      const now = Date.now();
      const canonicalTagsByItem = await normalizeNewRowTopics(
        ctx,
        newRows,
        scored,
        now
      );
      await learnTopics(ctx, newRows, canonicalTagsByItem, now);
      const {
        plan: mergePlan,
        clusterGate: gate,
        clusterRefs: refs,
      } = await planMerges(ctx, newRows, scored, canonicalTagsByItem, now);
      result.clusterGate = gate;
      result.clusterRefs = refs;
      if (!runChainStep(ctx, "translate")) return result;

      const publishedRows = selectPublishedRows(newRows, scored, mergePlan);
      const translated = await translatePublishedRows(
        ctx,
        newRows,
        publishedRows
      );

      result.translateDown = publishedRows.length > 0 && translated.size === 0;
      result.merged = mergePlan.merged.size;
      result.published = publishedRows.length;
      result.rejected = newRows.length - result.merged - result.published;

      tallySourceOutcomes(sourceHealth, newRows, publishedRows, mergePlan);
      resolveSkipReasons(sourceHealth, fetched.fetchFailures);
      await carrySourceStreaks(ctx, sourceHealth, sources);
      result.sourceHealthComplete = true;

      for (const score of scored.values()) result.tokens += score.tokens;
      for (const translation of translated.values())
        result.tokens += translation.tokens;

      if (runChainStep(ctx, "write")) {
        await writeItems(ctx, {
          newRows,
          scored,
          translated,
          mergePlan,
          canonicalTagsByItem,
          now,
        });
        result.writtenRows = publishedRows;
        await collectModelReleases(ctx, fetched.fetchedBySource);
        result.viEnglish = tallyViEnglish(translated.values());
      }
      return result;
    };

    try {
      if (runChainStep(ctx, "fetch")) {
        const fresh = await ingestFreshItems();
        sourceHealthComplete = fresh.sourceHealthComplete;
        itemsFetched = fresh.itemsFetched;
        itemsNew = fresh.itemsNew;
        merged = fresh.merged;
        published = fresh.published;
        rejected = fresh.rejected;
        scoreAndTranslateTokens += fresh.tokens;
        viEnglish = fresh.viEnglish;
        clusterGate = fresh.clusterGate;
        clusterRefs = fresh.clusterRefs;
        liveTranslateDown = fresh.translateDown;
        publishedRows = fresh.writtenRows;
        await dispatchImageRenders(ctx, published);
        if (published > 0 || merged > 0) {
          await announceContentChange(ctx, "edge-purge-items", true);
        }
      }

      if (!skipUnselectedStep(ctx, "backfill-content")) {
        backfilledSummaries = await backfillContent(ctx);
      }

      if (!skipUnselectedStep(ctx, "backfill-translate")) {
        if (liveTranslateDown) {
          recordStep(
            steps,
            "backfill-translate",
            "skipped",
            "the live translate step got none of its rows back"
          );
        } else {
          const backfillTranslate = await backfillTranslations(ctx);
          backfilledTranslations = backfillTranslate.translated;
          backfillTranslateTokens = backfillTranslate.tokens;
          rewritten.vi = backfillTranslate.ids;
          viEnglish = mergeViEnglish(viEnglish, backfillTranslate.viEnglish);
        }
      }

      if (!skipUnselectedStep(ctx, "backfill-en-summary")) {
        const enSummary = await backfillEnSummaries(ctx);
        backfillTranslateTokens += enSummary.tokens;
        rewritten.en = enSummary.ids;
      }

      backfillTranslateTokens += await generateSummaryLengths(ctx);

      if (!skipUnselectedStep(ctx, "backfill-score")) {
        const backfillScore = await backfillScores(ctx);
        scoreAndTranslateTokens += backfillScore.tokens;
      }

      if (!skipUnselectedStep(ctx, "qa-translations")) {
        const qaStats = await qaTranslations(ctx);
        qaRated = qaStats.rated;
        qaAdjusted = qaStats.adjusted;
        qaTokens = qaStats.tokens;
      }

      if (!skipUnselectedStep(ctx, "inbound-email")) {
        await processInboundEmail(ctx);
      }

      if (!skipUnselectedStep(ctx, "review-suggestions")) {
        const suggestionsStats = await reviewSuggestions(ctx);
        suggestionsReviewed = suggestionsStats.reviewed;
        suggestionsTokens = suggestionsStats.tokens;
      }

      if (!skipUnselectedStep(ctx, "review-submissions")) {
        const submissionsStats = await reviewSubmissions(ctx);
        submissionsReviewed = submissionsStats.reviewed;
        submissionsTokens = submissionsStats.tokens;
      }

      if (!skipUnselectedStep(ctx, "freshness")) {
        await freshnessCheck(ctx);
      }

      if (!skipUnselectedStep(ctx, "semantic-index")) {
        await indexStoryVectors(ctx);
      }

      if (!skipUnselectedStep(ctx, "tldr")) {
        const tldrStats = await generateTldr(ctx);
        tldrGenerated = tldrStats.generated;
        tldrTokens = tldrStats.tokens;
        tldrPreview = tldrStats.preview;
      }

      storyCardTokens = await generateStoryCards(ctx);

      if (!skipUnselectedStep(ctx, "explain")) {
        explainTokens = await generateExplain(ctx);
      }

      if (!skipUnselectedStep(ctx, "related")) {
        await generateRelated(ctx);
      }

      if (!skipUnselectedStep(ctx, "weekly")) {
        const weeklyStats = await generateWeekly(ctx);
        weeklyTokens = weeklyStats.tokens;
        weeklyPreview = weeklyStats.preview;
      }

      if (!skipUnselectedStep(ctx, "papers")) {
        await collectPaperCatalog(ctx);
      }

      if (!skipUnselectedStep(ctx, "paper-dossier")) {
        dossierSubrequests = await collectPaperDossiers(ctx);
      }

      if (!skipUnselectedStep(ctx, "paper")) {
        paperTokens = await generatePaper(ctx);
      }

      if (!skipUnselectedStep(ctx, "day-card")) {
        await prerenderDayCards(ctx);
      }

      await announceContentChange(ctx, "edge-purge-content", true);

      if (!skipUnselectedStep(ctx, "email")) {
        emailsSent = await sendEmailDigest(ctx);
      }

      if (!skipUnselectedStep(ctx, "notify")) {
        const notifyResult = await notifyChannels(ctx);
        notified = notifyResult.sent;
        notifyReason = notifyResult.reasons;
      }

      if (!skipUnselectedStep(ctx, "push")) {
        await pushStep(ctx);
      }

      if (!skipUnselectedStep(ctx, "indexnow")) {
        await submitIndexNow(ctx, { publishedRows, rewritten });
      }

      if (!skipUnselectedStep(ctx, "paper-deck")) {
        paperDeckTokens = await generatePaperDecks(ctx, dossierSubrequests);
      }
    } catch (error) {
      runError = sanitizeError(error)?.message ?? "ingest run failed";
      console.error("ingest run failed:", error);
      await reportPipelineException(error, {
        step: "ingest",
        kind: "exception",
      });
    } finally {
      const alerts = await safeStep(
        step,
        "health-check",
        [] as string[],
        () =>
          runHealthCheck(this.env, {
            runId,
            steps,
            viEnglish,
            clusterGate,
            sourceHealth: sourceHealthComplete ? sourceHealth : undefined,
            dryRun: mode.dryRun,
          }),
        { steps }
      );
      recordStep(steps, "close-run", "recording");
      const stats = buildRunStats({
        ...ingestModeStats(mode),
        bySource,
        sourceHealth: sourceHealthComplete ? sourceHealth : undefined,
        steps,
        new: itemsNew,
        merged,
        rejected,
        published,
        tokens:
          scoreAndTranslateTokens +
          backfillTranslateTokens +
          qaTokens +
          suggestionsTokens +
          submissionsTokens +
          tldrTokens +
          storyCardTokens +
          weeklyTokens +
          explainTokens +
          paperTokens +
          paperDeckTokens,
        backfilledSummaries,
        backfilledTranslations,
        viEnglish,
        clusterGate,
        clusterRefs,
        qaRated,
        qaAdjusted,
        suggestionsReviewed,
        submissionsReviewed,
        tldrGenerated,
        emailsSent,
        notified,
        notifyReason,
        alerts,
        tldrPreview,
        weeklyPreview,
      });

      const finishedAtMs = Date.now();
      const row = {
        id: runId,
        startedAt,
        finishedAt: toEpochSeconds(finishedAtMs),
        itemsFetched,
        itemsNew,
        error: runError,
        statsJson: serializeRunStats(stats),
      };

      await closeRun(step, this.env.DB, row);
      if (!mode.dryRun && runError === null) {
        await dispatchEditionReview(this.env, finishedAtMs);
      }
      await announceContentChange(ctx, "edge-purge-final", false);
    }
  }
}
