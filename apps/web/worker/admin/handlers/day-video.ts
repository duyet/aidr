import {
  DAY_VIDEO_POST_CHANNELS,
  DAY_VIDEO_TITLE_MAX,
  type DayVideoPostChannel,
  isDayVideoPostChannel,
  parseYoutubeId,
} from "../../../src/lib/day-video.js";
import type { Lang } from "../../../src/lib/types.js";
import { syncDigestVideoButton } from "../../notify/index.js";
import {
  sendDayVideoToTelegram,
  telegramChatId,
} from "../../notify/telegram.js";
import type { Env } from "../../types.js";
import { isRecord } from "../input.js";
import { type HandlerError, isHandlerError, writeAudit } from "./common.js";

interface DayVideoRecord {
  date: string;
  lang: Lang;
  youtube_id: string | null;
  short_id: string | null;
  title: string | null;
}

interface DayVideoRow {
  youtube_id: string | null;
  short_id: string | null;
  title: string | null;
  youtube_id_vi: string | null;
  short_id_vi: string | null;
  title_vi: string | null;
}

const DAY_VIDEO_COLUMNS =
  "youtube_id, short_id, title, youtube_id_vi, short_id_vi, title_vi";

const DAY_VIDEO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDayVideoDate(date: unknown): date is string {
  if (typeof date !== "string" || !DAY_VIDEO_DATE_RE.test(date)) return false;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return (
    Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date
  );
}

/** undefined = English (the default); anything but "en"/"vi" is rejected. */
function dayVideoLang(value: unknown): { lang: Lang } | HandlerError {
  if (value === undefined) return { lang: "en" };
  if (value === "en" || value === "vi") return { lang: value };
  return { error: 'lang must be "en" or "vi"', status: 400 };
}

function dayVideoForLang(row: DayVideoRow | null, lang: Lang) {
  return lang === "vi"
    ? {
        youtube_id: row?.youtube_id_vi ?? null,
        short_id: row?.short_id_vi ?? null,
        title: row?.title_vi ?? null,
      }
    : {
        youtube_id: row?.youtube_id ?? null,
        short_id: row?.short_id ?? null,
        title: row?.title ?? null,
      };
}

/** undefined = keep the stored value, null = clear, string = new id. */
function dayVideoIdField(
  value: unknown,
  label: string
): { id: string | null | undefined } | HandlerError {
  if (value === undefined) return { id: undefined };
  if (value === null || value === "") return { id: null };
  const id = parseYoutubeId(value);
  if (!id) {
    return {
      error: `${label} must be a YouTube URL or an 11-character video id`,
      status: 400,
    };
  }
  return { id };
}

function hasAnyDayVideoId(row: DayVideoRow): boolean {
  return Boolean(
    row.youtube_id || row.short_id || row.youtube_id_vi || row.short_id_vi
  );
}

/**
 * Upsert the video and/or Short shown on `/date/:date` for one language
 * (`lang`, default "en"). Each field is set or cleared independently;
 * omitted fields keep their stored value. The row must keep at least one id
 * across both languages — use `deleteDayVideo` to remove it.
 */
export async function setDayVideo(
  env: Env,
  date: unknown,
  input: unknown,
  actor: string | null
): Promise<
  { ok: true; video: DayVideoRecord; digest_button: string } | HandlerError
> {
  if (!validDayVideoDate(date)) {
    return { error: "date must be a real YYYY-MM-DD day", status: 400 };
  }
  if (!isRecord(input)) {
    return { error: "body must be an object", status: 400 };
  }
  const langField = dayVideoLang(input.lang);
  if (isHandlerError(langField)) return langField;
  const { lang } = langField;
  const video = dayVideoIdField(input.video, "video");
  if (isHandlerError(video)) return video;
  const short = dayVideoIdField(input.short, "short");
  if (isHandlerError(short)) return short;
  if (
    input.title !== undefined &&
    input.title !== null &&
    typeof input.title !== "string"
  ) {
    return { error: "title must be a string", status: 400 };
  }
  if (
    video.id === undefined &&
    short.id === undefined &&
    input.title === undefined
  ) {
    return { error: "set at least one of video, short, title", status: 400 };
  }

  const existing = await env.DB.prepare(
    `SELECT ${DAY_VIDEO_COLUMNS} FROM day_videos WHERE date = ?`
  )
    .bind(date)
    .first<DayVideoRow>();
  const current = dayVideoForLang(existing, lang);
  const title =
    input.title === undefined
      ? current.title
      : typeof input.title === "string" && input.title.trim()
        ? input.title.trim().slice(0, DAY_VIDEO_TITLE_MAX)
        : null;
  const next: DayVideoRecord = {
    date,
    lang,
    youtube_id: video.id === undefined ? current.youtube_id : video.id,
    short_id: short.id === undefined ? current.short_id : short.id,
    title,
  };
  const row: DayVideoRow = {
    youtube_id: existing?.youtube_id ?? null,
    short_id: existing?.short_id ?? null,
    title: existing?.title ?? null,
    youtube_id_vi: existing?.youtube_id_vi ?? null,
    short_id_vi: existing?.short_id_vi ?? null,
    title_vi: existing?.title_vi ?? null,
  };
  if (lang === "vi") {
    row.youtube_id_vi = next.youtube_id;
    row.short_id_vi = next.short_id;
    row.title_vi = next.title;
  } else {
    row.youtube_id = next.youtube_id;
    row.short_id = next.short_id;
    row.title = next.title;
  }
  if (!hasAnyDayVideoId(row)) {
    return {
      error:
        "a day video needs a video or a short; delete the row to remove everything",
      status: 400,
    };
  }

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO day_videos
       (date, youtube_id, short_id, title, youtube_id_vi, short_id_vi, title_vi,
        added_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       youtube_id = excluded.youtube_id,
       short_id = excluded.short_id,
       title = excluded.title,
       youtube_id_vi = excluded.youtube_id_vi,
       short_id_vi = excluded.short_id_vi,
       title_vi = excluded.title_vi,
       added_by = excluded.added_by,
       updated_at = excluded.updated_at`
  )
    .bind(
      date,
      row.youtube_id,
      row.short_id,
      row.title,
      row.youtube_id_vi,
      row.short_id_vi,
      row.title_vi,
      actor,
      now,
      now
    )
    .run();
  await writeAudit(
    env,
    "day_video_set",
    JSON.stringify({
      date,
      lang,
      youtube_id: next.youtube_id,
      short_id: next.short_id,
    }),
    actor
  );
  // The digest usually went out before the video was uploaded.
  const digest_button = await syncDigestVideoButton(
    env,
    date,
    lang,
    next.youtube_id ?? next.short_id
  );
  return { ok: true, video: next, digest_button };
}

export async function deleteDayVideo(
  env: Env,
  date: unknown,
  lang?: unknown
): Promise<
  { ok: true; date: string; lang?: Lang; deleted: boolean } | HandlerError
> {
  if (!validDayVideoDate(date)) {
    return { error: "date must be a real YYYY-MM-DD day", status: 400 };
  }
  if (lang === undefined || lang === null) {
    const result = await env.DB.prepare("DELETE FROM day_videos WHERE date = ?")
      .bind(date)
      .run();
    const deleted = (result.meta?.changes ?? 0) > 0;
    if (deleted) await writeAudit(env, "day_video_delete", date);
    return { ok: true, date, deleted };
  }
  const langField = dayVideoLang(lang);
  if (isHandlerError(langField)) return langField;
  const scope = langField.lang;
  const existing = await env.DB.prepare(
    `SELECT ${DAY_VIDEO_COLUMNS} FROM day_videos WHERE date = ?`
  )
    .bind(date)
    .first<DayVideoRow>();
  const stored = dayVideoForLang(existing, scope);
  if (!existing || (!stored.youtube_id && !stored.short_id && !stored.title)) {
    return { ok: true, date, lang: scope, deleted: false };
  }
  const remaining: DayVideoRow = {
    ...existing,
    ...(scope === "vi"
      ? { youtube_id_vi: null, short_id_vi: null, title_vi: null }
      : { youtube_id: null, short_id: null, title: null }),
  };
  if (hasAnyDayVideoId(remaining)) {
    const columns =
      scope === "vi"
        ? "youtube_id_vi = NULL, short_id_vi = NULL, title_vi = NULL"
        : "youtube_id = NULL, short_id = NULL, title = NULL";
    await env.DB.prepare(
      `UPDATE day_videos SET ${columns}, updated_at = ? WHERE date = ?`
    )
      .bind(Date.now(), date)
      .run();
  } else {
    await env.DB.prepare("DELETE FROM day_videos WHERE date = ?")
      .bind(date)
      .run();
  }
  await writeAudit(
    env,
    "day_video_delete",
    JSON.stringify({ date, lang: scope })
  );
  return { ok: true, date, lang: scope, deleted: true };
}

const DAY_VIDEO_POST_REF_MAX = 100;

/**
 * Record that the day's video reached a channel the Worker cannot read back
 * (Telegram), for the day video watchdog. Idempotent: a repeat keeps the
 * first `recorded_at` and stores the latest ref.
 */
export async function recordDayVideoPost(
  env: Env,
  date: unknown,
  input: unknown
): Promise<
  | { ok: true; date: string; channel: DayVideoPostChannel; ref: string }
  | HandlerError
> {
  if (!validDayVideoDate(date)) {
    return { error: "date must be a real YYYY-MM-DD day", status: 400 };
  }
  if (!isRecord(input)) {
    return { error: "body must be an object", status: 400 };
  }
  if (!isDayVideoPostChannel(input.channel)) {
    return {
      error: `channel must be one of ${DAY_VIDEO_POST_CHANNELS.join(", ")}`,
      status: 400,
    };
  }
  const ref = typeof input.ref === "string" ? input.ref.trim() : "";
  if (!ref || ref.length > DAY_VIDEO_POST_REF_MAX) {
    return {
      error: `ref must be a non-empty string of at most ${DAY_VIDEO_POST_REF_MAX} characters`,
      status: 400,
    };
  }
  await env.DB.prepare(
    `INSERT INTO day_video_posts (date, channel, ref, recorded_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(date, channel) DO UPDATE SET ref = excluded.ref`
  )
    .bind(date, input.channel, ref, Date.now())
    .run();
  return { ok: true, date, channel: input.channel, ref };
}

/**
 * Post a day's video (the given language's `youtube_id`) to Telegram. 404 when
 * that language has no 16:9 video — the other language's is never used.
 * `chat_id` overrides the language's configured channel (a staging chat).
 */
export async function sendDayVideoTelegram(
  env: Env,
  date: unknown,
  input: unknown
): Promise<
  | {
      ok: true;
      chat_id: string;
      message_id: string;
      digest_button?: string;
      recorded?: boolean;
    }
  | HandlerError
> {
  if (!validDayVideoDate(date)) {
    return { error: "date must be a real YYYY-MM-DD day", status: 400 };
  }
  if (!isRecord(input)) {
    return { error: "body must be an object", status: 400 };
  }
  if (input.lang !== "en" && input.lang !== "vi") {
    return { error: 'lang must be "en" or "vi"', status: 400 };
  }
  const lang: Lang = input.lang;
  if (
    input.chat_id !== undefined &&
    (typeof input.chat_id !== "string" || !input.chat_id.trim())
  ) {
    return { error: "chat_id must be a non-empty string", status: 400 };
  }
  const row = await env.DB.prepare(
    `SELECT ${DAY_VIDEO_COLUMNS} FROM day_videos WHERE date = ?`
  )
    .bind(date)
    .first<DayVideoRow>();
  const stored = dayVideoForLang(row, lang);
  if (!stored.youtube_id) {
    return {
      error: `no ${lang} youtube_id stored for ${date}; set it first`,
      status: 404,
    };
  }
  const chat =
    typeof input.chat_id === "string" ? input.chat_id.trim() : undefined;
  const chatId = chat ?? telegramChatId(env, lang).id;
  if (!chatId) {
    return {
      error: `no Telegram chat for ${lang}: pass chat_id or set ${telegramChatId(env, lang).source}`,
      status: 409,
    };
  }
  if (!env.TELEGRAM_BOT_TOKEN?.trim()) {
    return { error: "TELEGRAM_BOT_TOKEN is not set", status: 409 };
  }
  const sent = await sendDayVideoToTelegram(env, chatId, {
    date,
    lang,
    youtubeId: stored.youtube_id,
    title: stored.title,
  });
  if (sent.status !== "sent") {
    return {
      error: `telegram send failed: ${sent.error}${sent.status === "unknown" ? " (outcome unknown; check the chat before retrying)" : ""}`,
      status: 502,
    };
  }
  await writeAudit(
    env,
    "day_video_telegram",
    JSON.stringify({
      date,
      lang,
      chat_id: chatId,
      message_id: sent.messageId ?? null,
    })
  );
  // Posting to the language's own channel also records the post for the
  // watchdog and brings that channel's digest up to date (its "▶ YouTube"
  // button); a staging chat leaves both alone. The post is out, so a failed
  // record is reported in the result, never as an error a caller retries.
  let recorded: boolean | undefined;
  if (!chat && sent.messageId) {
    try {
      await recordDayVideoPost(env, date, {
        channel: `telegram-${lang}`,
        ref: `${chatId}/${sent.messageId}`,
      });
      recorded = true;
    } catch (error) {
      console.error("day video post record failed:", error);
      recorded = false;
    }
  }
  const digest_button = chat
    ? undefined
    : await syncDigestVideoButton(env, date, lang, stored.youtube_id);
  return {
    ok: true,
    chat_id: chatId,
    message_id: sent.messageId ?? "",
    ...(digest_button ? { digest_button } : {}),
    ...(recorded === undefined ? {} : { recorded }),
  };
}
