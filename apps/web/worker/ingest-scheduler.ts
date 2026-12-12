import { DurableObject } from "cloudflare:workers";
import { maybeSyncGa4Insights } from "./ga4/insights.js";
import {
  armAlarmAt,
  blockedByOpenRun,
  closeFailedCreate,
  type IngestTickOpts,
  type IngestTickResult,
  isSchedulerPaused,
  nextAlarmAt,
  persistCreatedIngestRun,
  shouldSkipIngest,
} from "./ingest-schedule.js";
import { syncFacebookPostStats } from "./notify/facebook-insights.js";
import { syncYoutubePostStats } from "./notify/youtube-stats.js";
import type { Env } from "./types.js";
import {
  type D1Runner,
  NOT_DRY_RUN_SQL,
  WORKFLOW_RUN_STARTED_AT_ORDER_SQL,
} from "./workflow-run.js";

const LAST_STARTED_KEY = "last_started_at";
const PREV_STARTED_KEY = "prev_started_at";

/**
 * Singleton Durable Object that fires ingest every 30 minutes without a Worker cron
 * trigger (Free accounts are capped at 5 crons). GitHub Actions remains a
 * watchdog; both paths call `tick()` so overlapping POSTs coalesce.
 */
export class NewsIngestScheduler extends DurableObject<Env> {
  async alarm(): Promise<void> {
    if (isSchedulerPaused(this.env)) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.tick();
    // Audience sync rides the 30-minute alarm behind its own 24h gate: this
    // account cannot spend Worker cron slots, and GA4 does not resolve finer
    // than a day anyway. Best-effort and swallowed — an audience snapshot is
    // never a reason to fail the ingest alarm.
    try {
      await maybeSyncGa4Insights(this.env);
    } catch (error) {
      console.error("ga4 audience sync tick failed:", error);
    }
    try {
      await syncFacebookPostStats(this.env);
    } catch (error) {
      console.error("facebook post stats tick failed:", error);
    }
    try {
      await syncYoutubePostStats(this.env);
    } catch (error) {
      console.error("youtube post stats tick failed:", error);
    }
  }

  async markStarted(_id: string): Promise<void> {
    const now = Date.now();
    await this.ctx.storage.put(LAST_STARTED_KEY, now);
    await this.ctx.storage.setAlarm(nextAlarmAt(now));
  }

  async canStart(opts: IngestTickOpts = {}): Promise<IngestTickResult> {
    if (isSchedulerPaused(this.env)) {
      await this.ctx.storage.deleteAlarm();
      return { id: null, skipped: true, reason: "scheduler paused" };
    }
    const now = Date.now();
    const lastStartedAt = await this.ctx.storage.get<number>(LAST_STARTED_KEY);

    // A skipped tick must leave the alarm where it is: the GitHub watchdog
    // posts every 15 minutes, so moving it here would push the alarm (and the
    // GA4 and Facebook syncs that ride it) out forever.
    if (shouldSkipIngest(lastStartedAt, now, opts)) {
      await this.ensureArmed();
      return {
        id: null,
        skipped: true,
        reason: "ran recently",
      };
    }
    if (!opts.force && (await previousRunStillOpen(this.env.DB, now))) {
      await this.ensureArmed();
      return {
        id: null,
        skipped: true,
        reason: "previous run still open",
      };
    }
    if (opts.scheduled === false) {
      await this.ensureArmed();
      return { id: null, skipped: false };
    }
    // Claim the window here, not after create(): two triggers that arrive
    // together must not both pass the gate.
    await this.ctx.storage.put(PREV_STARTED_KEY, lastStartedAt ?? null);
    await this.ctx.storage.put(LAST_STARTED_KEY, now);
    await this.ctx.storage.setAlarm(nextAlarmAt(now));
    return { id: null, skipped: false };
  }

  /** Give the window back after a start that never produced a run, so a
   * failed create() does not block ingest for 25 minutes. */
  async releaseStart(): Promise<void> {
    const previous = await this.ctx.storage.get<number | null>(
      PREV_STARTED_KEY
    );
    if (typeof previous === "number") {
      await this.ctx.storage.put(LAST_STARTED_KEY, previous);
    } else {
      await this.ctx.storage.delete(LAST_STARTED_KEY);
    }
    await this.ctx.storage.delete(PREV_STARTED_KEY);
  }

  async startInstance(id: string): Promise<IngestTickResult> {
    try {
      await this.env.NEWS_INGEST.create({ id });
    } catch (error) {
      console.error("ingest scheduler create failed:", error);
      await closeFailedCreate(this.env.DB, id, error);
      await this.releaseStart();
      return {
        id,
        skipped: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    return { id, skipped: false };
  }

  async tick(opts: IngestTickOpts = {}): Promise<IngestTickResult> {
    const gate = await this.canStart(opts);
    if (gate.skipped) return gate;

    const id = crypto.randomUUID();
    const result: IngestTickResult = { id, skipped: false };
    await persistCreatedIngestRun(this.env.DB, result);
    return this.startInstance(id);
  }

  async ensureArmed(): Promise<void> {
    if (isSchedulerPaused(this.env)) return;
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) {
      await this.ctx.storage.setAlarm(armAlarmAt(Date.now()));
    }
  }
}

/** Latest non-dry run still has finished_at = started_at. A read failure
 * does not block the start; the 25-minute window still applies. */
async function previousRunStillOpen(
  db: D1Runner | undefined,
  nowMs: number
): Promise<boolean> {
  if (!db) return false;
  try {
    const row = await db
      .prepare(
        `SELECT started_at, finished_at, error FROM workflow_runs
         WHERE ${NOT_DRY_RUN_SQL}
         ORDER BY ${WORKFLOW_RUN_STARTED_AT_ORDER_SQL} DESC, id DESC
         LIMIT 1`
      )
      .bind()
      .first<{
        started_at: number | null;
        finished_at: number | null;
        error: string | null;
      }>();
    if (!row) return false;
    return blockedByOpenRun(row.started_at, row.finished_at, nowMs, row.error);
  } catch (error) {
    console.error("open-run check failed:", error);
    return false;
  }
}
