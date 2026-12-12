/**
 * Push jobs are derived from the Telegram `sent` rows in `notifications`, so a
 * push never carries a story the channel did not choose (ALGORITHM.md §12).
 * The one exception is the paper of the day, derived from `paper_of_day`.
 * This step only decides and enqueues; `consume.ts` sends.
 */

import { timelineOfPushKind } from "../../src/lib/interests.js";
import { CHANNEL_LANG } from "../../src/lib/trending-posts.js";
import type { Lang } from "../../src/lib/types.js";
import type { IngestContext } from "../ingest/context.js";
import { DRY_RUN_SKIP_REASON } from "../ingest/mode.js";
import { recordStep } from "../run-stats.js";
import type { Env } from "../types.js";
import { safeStep } from "../workflow-step.js";
import { apnsConfig } from "./apns.js";
import { PUSH_KINDS, type PushKind, pushEnabled } from "./devices.js";

/** `refresh` is the silent push: it shows nothing and no cap counts it. */
export type PushJobKind = PushKind | "refresh";

export interface PushMessage {
  kind: PushJobKind;
  lang: Lang;
  ref: string;
  /** The last `push_devices.rowid` already done. */
  after: number;
}

/** Alerts per language and timeline in a rolling 24 hours, all kinds of that
 *  timeline together. A device is in one timeline, so this is its cap. */
export const MAX_ALERTS_PER_DAY = 3;
/** Trending's own share of that. */
export const MAX_TRENDING_PER_DAY = 2;

const DAY_MS = 24 * 60 * 60_000;

const LANG_CASE = `CASE n.channel ${Object.entries(CHANNEL_LANG)
  .map(([channel, lang]) => `WHEN '${channel}' THEN '${lang}'`)
  .join(" ")} END`;
const CHANNELS = Object.keys(CHANNEL_LANG)
  .map((channel) => `'${channel}'`)
  .join(", ");

const TELEGRAM_LOOKBACK_MS = 2 * 60 * 60_000;

type JobStatus = "queued" | "seeded";

interface Source {
  kind: PushJobKind;
  lookbackMs: number;
  insert: (env: Env, status: JobStatus, nowMs: number) => Promise<void>;
}

/** A job for each Telegram post that was sent. */
function fromTelegram(
  kind: PushJobKind,
  ref: string,
  where: string
): Source["insert"] {
  return async (env, status, nowMs) => {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO push_jobs (kind, lang, ref, created_at, status)
       SELECT ?, ${LANG_CASE}, ${ref}, ?, ?
         FROM notifications n
        WHERE n.channel IN (${CHANNELS}) AND n.status = 'sent'
          AND ${where} AND n.posted_at >= ?
        ORDER BY n.posted_at, n.rowid`
    )
      .bind(kind, nowMs, status, nowMs - TELEGRAM_LOOKBACK_MS)
      .run();
  };
}

const PAPER_LOOKBACK_MS = 12 * 60 * 60_000;
const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A job for each language that has an explainer for a recent pick. No
 *  fallback: a missing Vietnamese explainer means no Vietnamese job. */
async function insertPaperJobs(
  env: Env,
  status: JobStatus,
  nowMs: number
): Promise<void> {
  for (const lang of ["en", "vi"] as const) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO push_jobs (kind, lang, ref, created_at, status)
       SELECT 'paper', ?, date, ?, ?
         FROM paper_of_day
        WHERE explainer_${lang} IS NOT NULL AND date >= ?`
    )
      .bind(lang, nowMs, status, utcDate(nowMs - PAPER_LOOKBACK_MS))
      .run();
  }
}

const SOURCES: readonly Source[] = [
  {
    kind: "trending",
    lookbackMs: TELEGRAM_LOOKBACK_MS,
    insert: fromTelegram(
      "trending",
      "n.item_id",
      "n.item_id NOT LIKE 'digest:%'"
    ),
  },
  {
    // An edition landed: that language's daily digest was posted.
    kind: "refresh",
    lookbackMs: TELEGRAM_LOOKBACK_MS,
    insert: fromTelegram(
      "refresh",
      "substr(n.item_id, 8)",
      "n.item_id LIKE 'digest:%' AND n.item_id NOT LIKE 'digest:%:top'"
    ),
  },
  { kind: "paper", lookbackMs: PAPER_LOOKBACK_MS, insert: insertPaperJobs },
];

/** The first run of a kind only remembers what is already posted, like the
 *  app's own first refresh. */
async function deriveJobs(
  env: Env,
  source: Source,
  nowMs: number
): Promise<void> {
  const started = await env.DB.prepare(
    "SELECT 1 FROM push_jobs WHERE kind = ? AND lang = '*' AND ref = ''"
  )
    .bind(source.kind)
    .first();
  if (started) {
    await source.insert(env, "queued", nowMs);
    return;
  }
  await source.insert(env, "seeded", nowMs);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO push_jobs (kind, lang, ref, created_at, status) VALUES (?, '*', '', ?, 'seeded')"
  )
    .bind(source.kind, nowMs)
    .run();
}

async function overCap(
  env: Env,
  kind: PushKind,
  lang: Lang,
  nowMs: number
): Promise<boolean> {
  const timeline = timelineOfPushKind(kind);
  const alertKinds = PUSH_KINDS.filter(
    (k) => timelineOfPushKind(k) === timeline
  )
    .map((k) => `'${k}'`)
    .join(", ");
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(kind = ?), 0) AS same
       FROM push_jobs
      WHERE lang = ? AND created_at > ? AND kind IN (${alertKinds})
        AND status IN ('enqueued', 'done', 'auth_error')`
  )
    .bind(kind, lang, nowMs - DAY_MS)
    .first<{ total: number; same: number }>();
  if ((row?.total ?? 0) >= MAX_ALERTS_PER_DAY) return true;
  return kind === "trending" && (row?.same ?? 0) >= MAX_TRENDING_PER_DAY;
}

export async function enqueuePushes(
  env: Env,
  nowMs: number = Date.now()
): Promise<{ skipped: "disabled" } | { enqueued: number; capped: number }> {
  const queue = env.PUSH_QUEUE;
  if (!pushEnabled(env) || !queue) return { skipped: "disabled" };
  let enqueued = 0;
  let capped = 0;
  for (const source of SOURCES) {
    await deriveJobs(env, source, nowMs);
    // The age filter keeps a job stranded by a queue outage from going out late.
    const { results } = await env.DB.prepare(
      `SELECT lang, ref FROM push_jobs
        WHERE kind = ? AND status = 'queued' AND created_at >= ?
        ORDER BY rowid`
    )
      .bind(source.kind, nowMs - source.lookbackMs)
      .all<{ lang: Lang; ref: string }>();
    for (const { lang, ref } of results ?? []) {
      const blocked =
        source.kind !== "refresh" &&
        (await overCap(env, source.kind, lang, nowMs));
      if (!blocked) {
        await queue.send({ kind: source.kind, lang, ref, after: 0 });
      }
      await env.DB.prepare(
        "UPDATE push_jobs SET status = ? WHERE kind = ? AND lang = ? AND ref = ? AND status = 'queued'"
      )
        .bind(blocked ? "capped" : "enqueued", source.kind, lang, ref)
        .run();
      if (blocked) capped++;
      else enqueued++;
    }
  }
  return { enqueued, capped };
}

/** An enabled but half-configured push fails loud, like the notifiers. */
export function assertPushConfig(env: Env): void {
  const config = apnsConfig(env);
  const missing = [
    ...(env.PUSH_QUEUE ? [] : ["PUSH_QUEUE"]),
    ...("missing" in config ? config.missing : []),
  ];
  if (missing.length > 0) {
    throw new Error(`PUSH_ENABLED is on but missing: ${missing.join(", ")}`);
  }
}

export async function pushStep(ctx: IngestContext): Promise<void> {
  const { step, env, steps } = ctx;
  if (ctx.mode.dryRun) {
    recordStep(steps, "push", "skipped", DRY_RUN_SKIP_REASON);
    return;
  }
  if (!pushEnabled(env)) {
    recordStep(steps, "push", "skipped", "PUSH_ENABLED is not set");
    return;
  }
  const result = await safeStep(
    step,
    "push",
    null,
    async () => {
      assertPushConfig(env);
      return enqueuePushes(env);
    },
    { steps }
  );
  if (!result || "skipped" in result) return;
  recordStep(
    steps,
    "push",
    `enqueued: ${result.enqueued}`,
    result.capped > 0 ? `capped: ${result.capped}` : undefined
  );
}
