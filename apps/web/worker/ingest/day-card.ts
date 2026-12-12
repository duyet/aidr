import {
  dayOgObjectKey,
  dayOgStaticKey,
  putDayCardObject,
  putDayCardStatic,
  validateDayCardPng,
} from "../../src/lib/og-cache.js";
import type { Lang } from "../../src/lib/types.js";
import { loadDayCard } from "../notify/day-card.js";
import {
  DIGEST_LOCAL_HOUR,
  digestKey,
  type NotificationRow,
  notifiers,
  readDigestNotificationRows,
  shouldSendDigest,
} from "../notify/index.js";
import { digestCardUrl } from "../notify/telegram.js";
import { recordStep } from "../run-stats.js";
import { getLocalHourAndDate } from "../subscribe/send.js";
import { AUDIENCE_TIMEZONE } from "../time.js";
import type { Env } from "../types.js";
import { safeErrorMessage, safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";
import { DRY_RUN_SKIP_REASON } from "./mode.js";

interface DayCardLangStats {
  rendered: number;
  skippedFresh: number;
  skippedEmpty: number;
  skippedNoSend: number;
  readFailed: number;
  skippedUnchanged: number;
  failed: number;
}

type DayCardStats = Record<Lang, DayCardLangStats>;

function emptyStats(): DayCardStats {
  return {
    en: {
      rendered: 0,
      skippedFresh: 0,
      skippedEmpty: 0,
      skippedNoSend: 0,
      readFailed: 0,
      skippedUnchanged: 0,
      failed: 0,
    },
    vi: {
      rendered: 0,
      skippedFresh: 0,
      skippedEmpty: 0,
      skippedNoSend: 0,
      readFailed: 0,
      skippedUnchanged: 0,
      failed: 0,
    },
  };
}

export function summarizeDayCardStats(stats: DayCardStats): string {
  return (["en", "vi"] as const)
    .map((lang) => {
      const s = stats[lang];
      const parts = [
        `${s.rendered} rendered`,
        `${s.skippedFresh} fresh`,
        `${s.skippedEmpty} empty`,
        `${s.skippedNoSend} no-send`,
      ];
      if (s.readFailed > 0) parts.push(`${s.readFailed} read-failed`);
      parts.push(`${s.skippedUnchanged} unchanged`);
      if (s.failed > 0) parts.push(`${s.failed} failed`);
      return `${lang}: ${parts.join(", ")}`;
    })
    .join("; ");
}

export async function prerenderDayCards(
  ctx: IngestContext
): Promise<DayCardStats> {
  const { step, env, steps } = ctx;
  if (ctx.mode.dryRun) {
    recordStep(steps, "day-card", "skipped", DRY_RUN_SKIP_REASON);
    return emptyStats();
  }
  if (!env.OG_CACHE) {
    recordStep(steps, "day-card", "skipped", "no OG_CACHE binding");
    return emptyStats();
  }
  const from = steps.length;
  const result = await safeStep(
    step,
    "day-card",
    emptyStats(),
    async () => {
      const stats = emptyStats();
      const now = Date.now();
      const { hour, date } = getLocalHourAndDate(now, AUDIENCE_TIMEZONE);
      let rows: Map<string, NotificationRow | null> | null = new Map();
      if (hour >= DIGEST_LOCAL_HOUR) {
        try {
          rows = await readDigestNotificationRows(
            env,
            notifiers.map((n) => n.id),
            digestKey(date)
          );
        } catch (error) {
          rows = null;
          console.warn(
            `day-card ${date}: digest eligibility read failed: ${safeErrorMessage(error)}; versioned cards stay on-demand`
          );
        }
      }
      for (const lang of ["en", "vi"] as const) {
        await prerenderLang(env, date, lang, now, hour, rows, stats[lang]);
      }
      return stats;
    },
    { steps }
  );
  const interrupted = steps
    .slice(from)
    .some((s) => s.name === "day-card" && s.action === "interrupted");
  if (!interrupted)
    recordStep(steps, "day-card", summarizeDayCardStats(result));
  return result;
}

async function prerenderLang(
  env: Env,
  date: string,
  lang: Lang,
  now: number,
  hour: number,
  rows: Map<string, NotificationRow | null> | null,
  stats: DayCardLangStats
): Promise<void> {
  const bucket = env.OG_CACHE;
  if (!bucket) return;
  let version: string | undefined;
  try {
    version = (await loadDayCard(env, date, lang))?.version;
  } catch (error) {
    stats.failed++;
    console.warn(
      `day-card ${date} ${lang}: card read failed: ${safeErrorMessage(error)}`
    );
  }
  const keys = [dayOgObjectKey(new URL(digestCardUrl({ date, lang })))];
  let staticKey: string | undefined;
  if (version) {
    const telegram = notifiers.find(
      (n) => n.lang === lang && n.id.startsWith("telegram")
    );
    if (rows === null) {
      stats.readFailed++;
    } else if (
      telegram &&
      shouldSendDigest(rows.get(telegram.id) ?? null, hour)
    ) {
      keys.push(
        dayOgObjectKey(new URL(digestCardUrl({ date, lang }, version)))
      );
      staticKey = dayOgStaticKey(date, lang, version);
      keys.push(staticKey);
    } else {
      stats.skippedNoSend++;
    }
  }
  const stale: string[] = [];
  let baseStamp: string | undefined;
  for (const key of keys) {
    const obj = await bucket.get(key).catch(() => null);
    if (key === keys[0]) baseStamp = obj?.customMetadata?.contentVersion;
    const expiresAt = Number(obj?.customMetadata?.expiresAt ?? 0);
    const fresh = Boolean(obj && (!expiresAt || now < expiresAt));
    if (key === keys[0] && obj && version) {
      const stamped = obj.customMetadata?.contentVersion;
      if (stamped === version) {
        if (fresh) stats.skippedFresh++;
        else stats.skippedUnchanged++;
        continue;
      }
      if (stamped !== undefined) {
        stale.push(key);
        continue;
      }
    }
    if (fresh) stats.skippedFresh++;
    else stale.push(key);
  }
  if (stale.length === 0) return;
  const { renderDayCard } = await import("../../src/lib/day-og-render.js");
  const { DAY_OG_WIDTH, DAY_OG_HEIGHT } = await import(
    "../../src/lib/day-og.js"
  );
  let bytes: Uint8Array<ArrayBuffer>;
  let maxAgeSec: number;
  let headers: Response;
  try {
    const rendered = await renderDayCard(env, date, lang, now);
    if (!rendered.store) {
      stats.skippedEmpty += stale.length;
      return;
    }
    bytes = new Uint8Array(await rendered.response.arrayBuffer());
    maxAgeSec = rendered.maxAgeSec;
    headers = rendered.response;
  } catch (error) {
    stats.failed += stale.length;
    console.warn(
      `day-card ${date} ${lang} ${stale.join(" ")}: render failed: ${safeErrorMessage(error)}`
    );
    return;
  }
  if (!validateDayCardPng(bytes, DAY_OG_WIDTH, DAY_OG_HEIGHT)) {
    stats.failed += stale.length;
    console.warn(
      `day-card ${date} ${lang} ${stale.join(" ")}: invalid PNG render, not stored`
    );
    return;
  }
  for (const key of stale) {
    try {
      if (key === staticKey) {
        await putDayCardStatic(bucket, key, bytes);
      } else {
        await putDayCardObject(
          bucket,
          key,
          new Response(bytes, headers),
          maxAgeSec,
          version ?? baseStamp
        );
      }
      stats.rendered++;
    } catch (error) {
      stats.failed++;
      console.warn(
        `day-card ${date} ${lang} ${key}: ${safeErrorMessage(error)}`
      );
    }
  }
}
