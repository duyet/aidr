/**
 * Queue consumer: one message is one page of devices for one job. A Worker
 * invocation has a subrequest budget, so fan-out cannot run in the ingest step.
 */
import {
  INTEREST_IDS,
  type InterestId,
  matchesInterest,
} from "../../src/lib/interests.js";
import { paperExplainerFor, paperTitleFor } from "../../src/lib/paper.js";
import { loadPaper } from "../../src/lib/paper-queries.js";
import type { Lang } from "../../src/lib/types.js";
import { reportDeliveryFailure } from "../bugsink.js";
import { mapWithConcurrency } from "../concurrency.js";
import { channelCopy, storyCopySql } from "../notify/index.js";
import type { Env } from "../types.js";
import {
  apnsConfig,
  type PushNotification,
  type PushTransport,
  paperPush,
  refreshPush,
  sendToDevice,
  trendingPush,
} from "./apns.js";
import { type ApnsEnvironment, disableDevice, pushEnabled } from "./devices.js";
import type { PushMessage } from "./jobs.js";

export const PAGE_SIZE = 200;
/** The Workers limit on simultaneous open connections. */
const SEND_CONCURRENCY = 6;

interface Device {
  rowid: number;
  token: string;
  env: ApnsEnvironment;
}

async function storyPush(
  env: Env,
  id: string,
  lang: Lang
): Promise<PushNotification | null> {
  const copy = storyCopySql(lang);
  const row = await env.DB.prepare(
    `SELECT ${copy.columns} FROM items i ${copy.join}
      WHERE i.id = ? AND i.status = 'published'`
  )
    .bind(id)
    .first<Parameters<typeof channelCopy>[0] & { id: string }>();
  const story = row ? channelCopy(row, lang) : null;
  return story ? trendingPush(story, lang) : null;
}

async function paperNote(
  env: Env,
  date: string,
  lang: Lang
): Promise<PushNotification | null> {
  const paper = await loadPaper(env.DB, date);
  const explainer = paper ? paperExplainerFor(paper, lang) : null;
  if (!paper || !explainer) return null;
  return paperPush(
    { date, title: paperTitleFor(paper, lang), tldr: explainer.tldr },
    lang
  );
}

/** The interests a story is on, worked out once for the whole job. */
async function topicsOfStory(env: Env, id: string): Promise<InterestId[]> {
  const row = await env.DB.prepare(
    "SELECT url, source_id, title, category, tags FROM items WHERE id = ?"
  )
    .bind(id)
    .first<{
      url: string;
      source_id: string;
      title: string;
      category: string | null;
      tags: string | null;
    }>();
  if (!row) return [];
  let tags: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.tags ?? "[]");
    if (Array.isArray(parsed)) {
      tags = parsed.filter((t): t is string => typeof t === "string");
    }
  } catch {
    // An unreadable tag list means no tag matches.
  }
  const item = { ...row, tags } as Parameters<typeof matchesInterest>[0];
  return INTEREST_IDS.filter((interest) => matchesInterest(item, interest));
}

function buildPush(
  env: Env,
  { kind, lang, ref }: PushMessage
): Promise<PushNotification | null> {
  if (kind === "trending") return storyPush(env, ref, lang);
  if (kind === "paper") return paperNote(env, ref, lang);
  // Edition and weekly alerts (plan 012) have no payload yet.
  return Promise.resolve(kind === "refresh" ? refreshPush() : null);
}

async function finishJob(
  env: Env,
  { kind, lang, ref }: PushMessage,
  status: "done" | "auth_error"
): Promise<void> {
  await env.DB.prepare(
    "UPDATE push_jobs SET status = ?, finished_at = ? WHERE kind = ? AND lang = ? AND ref = ?"
  )
    .bind(status, Date.now(), kind, lang, ref)
    .run();
}

async function failAuth(
  env: Env,
  message: PushMessage,
  reason: string
): Promise<void> {
  await finishJob(env, message, "auth_error");
  await reportDeliveryFailure(env, `APNs refused the sender: ${reason}`, {
    channel: "apns",
    kind: message.kind,
  });
}

async function processMessage(
  env: Env,
  message: PushMessage,
  transport: PushTransport | undefined
): Promise<void> {
  // The switch also stops pages already queued.
  if (!pushEnabled(env)) return;
  const { kind, lang, ref, after } = message;
  const job = await env.DB.prepare(
    "SELECT status, cursor FROM push_jobs WHERE kind = ? AND lang = ? AND ref = ?"
  )
    .bind(kind, lang, ref)
    .first<{ status: string; cursor: number }>();
  if (!job || (job.status !== "queued" && job.status !== "enqueued")) return;

  const config = apnsConfig(env);
  if ("missing" in config) {
    await failAuth(env, message, `missing ${config.missing.join(", ")}`);
    return;
  }
  const push = await buildPush(env, message);
  if (!push) {
    await finishJob(env, message, "done");
    return;
  }

  // A silent refresh goes to every registered device; an alert only to the
  // devices that chose that kind. A device with topics gets a trending alert
  // only for a story on one of them; a story on no topic goes only to devices
  // with no filter.
  const kindFilter =
    kind === "refresh" ? "" : "AND instr(',' || kinds || ',', ?) > 0";
  const topics = kind === "trending" ? await topicsOfStory(env, ref) : [];
  const topicFilter =
    kind === "trending"
      ? `AND (topics = ''${topics
          .map(() => " OR instr(',' || topics || ',', ?) > 0")
          .join("")})`
      : "";
  const { results } = await env.DB.prepare(
    `SELECT rowid AS rowid, token, env FROM push_devices
      WHERE lang = ? AND disabled_at IS NULL ${kindFilter} ${topicFilter}
        AND rowid > ?
      ORDER BY rowid LIMIT ${PAGE_SIZE}`
  )
    .bind(
      lang,
      ...(kind === "refresh" ? [] : [`,${kind},`]),
      ...topics.map((id) => `,${id},`),
      Math.max(after, job.cursor)
    )
    .all<Device>();
  const devices = results ?? [];

  let sent = 0;
  let failed = 0;
  let authReason: string | null = null;
  await mapWithConcurrency(devices, SEND_CONCURRENCY, async (device) => {
    if (authReason) return;
    const result = await sendToDevice(config, device, push, transport);
    if (result.outcome === "sent") {
      sent++;
    } else if (result.outcome === "auth_error") {
      authReason = result.reason ?? "unknown";
    } else {
      failed++;
      if (result.outcome === "disable") {
        await disableDevice(
          env.DB,
          device.token,
          result.reason ?? "Unregistered",
          Date.now()
        );
      }
    }
  });

  const last = devices.at(-1)?.rowid;
  if (last !== undefined) {
    await env.DB.prepare(
      `UPDATE push_jobs SET cursor = ?, sent = sent + ?, failed = failed + ?
        WHERE kind = ? AND lang = ? AND ref = ?`
    )
      .bind(last, sent, failed, kind, lang, ref)
      .run();
  }
  if (authReason) {
    await failAuth(env, message, authReason);
    return;
  }
  if (devices.length === PAGE_SIZE && last !== undefined) {
    await env.PUSH_QUEUE?.send({ kind, lang, ref, after: last });
    return;
  }
  await finishJob(env, message, "done");
}

export async function consumePushBatch(
  batch: MessageBatch<PushMessage>,
  env: Env,
  transport?: PushTransport
): Promise<void> {
  for (const message of batch.messages) {
    try {
      await processMessage(env, message.body, transport);
      message.ack();
    } catch (error) {
      console.error("push consumer:", error);
      message.retry();
    }
  }
}
