import { parseDayVideoRow } from "../../src/lib/feed-queries.js";
import { categoryLabel } from "../../src/lib/lang.js";
import { absoluteSiteUrl } from "../../src/lib/locale-url.js";
import { type MailFont, normalizeMailFont } from "../../src/lib/mail-font.js";
import {
  type MailFormat,
  normalizeMailFormat,
} from "../../src/lib/mail-format.js";
import {
  type MailFrequency,
  normalizeMailFrequency,
  normalizeWeeklyDay,
  type WeeklyDay,
  weekdayName,
} from "../../src/lib/mail-frequency.js";
import { SITE_URL } from "../../src/lib/site.js";
import { storyPath } from "../../src/lib/slug.js";
import { weekBounds } from "../../src/lib/week.js";
import { parseJsonArray, parseStoryLines } from "../../src/lib/week-model.js";
import { reportDeliveryFailure } from "../bugsink.js";
import {
  type Edition,
  loadEdition,
  type TldrBulletLike,
} from "../digest/edition.js";
import {
  type DigestVideo,
  renderDigestEmail,
  renderNoteEmail,
  settingsUrl,
  unsubscribeUrl,
  type WeeklyMailMeta,
} from "../mail/render.js";
import { ensureMailSchema } from "../mail/schema.js";
import { digestFrom, sendSubscriberEmail } from "../mail/send.js";
import { recordMailStat } from "../mail/stats.js";
import { canonicalizeMediaImageUrl } from "../media.js";
import type { Env } from "../types.js";
import {
  digestWindow,
  isoWeekOfWindow,
  shiftDate,
  weekdayOf,
} from "../weekly-digest.js";
import { DEFAULT_TIMEZONE, isValidTimezone } from "./handlers.js";

export type { TldrBulletLike } from "../digest/edition.js";
export {
  editionBullets,
  loadEdition,
  primaryItemId,
  topBullets,
} from "../digest/edition.js";

export interface SubscriberRow {
  email: string;
  lang: string;
  unsubscribe_token: string;
  timezone: string | null;
  last_sent_date: string | null;
  digest_size?: number | null;
  mail_format?: string | null;
  mail_font?: string | null;
  frequency?: string | null;
  last_weekly_sent?: string | null;
  weekly_day?: number | null;
}

export interface TldrSnapshotRow {
  date: string;
  bullets_en: string | null;
  bullets_vi: string | null;
  sent_at: number | null;
}

const MAX_BULLETS = 5;

export function digestSizeFor(value: unknown): 3 | 5 | 10 {
  if (value === 3 || value === 10 || value === 5) return value;
  return 5;
}
export const DIGEST_LOCAL_HOUR = 7;

export function getLocalHourAndDate(
  nowMs: number,
  timezone: string | null | undefined
): { hour: number; date: string } {
  const tz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(nowMs)).map((p) => [p.type, p.value])
  );
  const hour = Number(parts.hour) % 24;
  return { hour, date: `${parts.year}-${parts.month}-${parts.day}` };
}

export function shouldSendForSubscriber(
  sub: Pick<SubscriberRow, "last_sent_date">,
  localHour: number,
  localDate: string
): boolean {
  if (localHour < DIGEST_LOCAL_HOUR) return false;
  return sub.last_sent_date === null || localDate > sub.last_sent_date;
}

export const WEEKLY_FALLBACK_HOUR = 13;

function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000
  );
}

export const WEEKLY_MIN_GAP_DAYS = 4;

function lastWeeklyEndDate(last: string | null | undefined): string | null {
  if (!last) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(last)) return last;
  return weekBounds(last)?.end ?? null;
}

export function shouldSendWeeklyForSubscriber(
  sub: Pick<SubscriberRow, "last_weekly_sent" | "weekly_day">,
  localHour: number,
  localDate: string,
  digest?: { fallback?: boolean }
): boolean {
  if (localHour < DIGEST_LOCAL_HOUR) return false;
  if (weekdayOf(localDate) !== normalizeWeeklyDay(sub.weekly_day)) {
    return false;
  }
  const { end } = digestWindow(localDate);
  const last = lastWeeklyEndDate(sub.last_weekly_sent);
  if (last && daysBetween(last, end) < WEEKLY_MIN_GAP_DAYS) return false;
  return !digest?.fallback || localHour >= WEEKLY_FALLBACK_HOUR;
}

export interface DigestBullet extends TldrBulletLike {
  headline?: string;
  source?: string;
  category?: string;
}

interface DigestExtras {
  video?: DigestVideo | null;
  weekVideos?: DigestVideo[];
  postalAddress?: string;
  font?: MailFont;
  weekly?: WeeklyMailMeta;
}

export function buildDigestEmail(
  date: string,
  bullets: DigestBullet[],
  lang: string,
  unsubscribeToken: string,
  max = MAX_BULLETS,
  format: MailFormat = "design",
  extras: DigestExtras = {}
): { subject: string; html: string; text: string } {
  const mailLang = lang === "en" ? "en" : "vi";
  const items = bullets.slice(0, max);
  return renderDigestEmail({
    date,
    lang: mailLang,
    stories: items.map((b) => ({
      text: b.text,
      url: b.item_id
        ? absoluteSiteUrl(storyPath({ id: b.item_id }), mailLang)
        : absoluteSiteUrl("/", mailLang),
      imageUrl: b.image_url
        ? (canonicalizeMediaImageUrl(b.image_url) ?? undefined)
        : undefined,
      headline: b.headline,
      source: b.source,
      category: b.category,
    })),
    unsubscribeUrl: unsubscribeUrl(unsubscribeToken, mailLang),
    settingsUrl: settingsUrl(unsubscribeToken, mailLang),
    format,
    font: extras.font,
    video: extras.video,
    weekVideos: extras.weekVideos,
    postalAddress: extras.postalAddress,
    feedbackToken: unsubscribeToken,
    weekly: extras.weekly,
  });
}

function confirmUrl(token: string): string {
  return `${SITE_URL}/api/subscribe/confirm?token=${encodeURIComponent(token)}&step=confirm`;
}

export async function sendConfirmEmail(
  env: Env,
  sub: { email: string; lang: string; unsubscribe_token: string }
): Promise<boolean> {
  const vi = sub.lang !== "en";
  const subject = vi
    ? "Xác nhận đăng ký AI;DR"
    : "Confirm your AI;DR subscription";
  const bodyMd = vi
    ? "Bấm nút bên dưới để xác nhận và bắt đầu nhận bản tin AI;DR.\n\nNếu bạn không đăng ký, cứ bỏ qua email này — bạn sẽ không nhận thêm gì.\n"
    : "Click the button below to confirm and start getting the AI;DR digest.\n\nIf you didn't sign up, ignore this email — you won't hear from us again.\n";
  const { html, text } = renderNoteEmail({
    subject,
    bodyMd,
    lang: vi ? "vi" : "en",
    unsubscribeUrl: unsubscribeUrl(sub.unsubscribe_token, vi ? "vi" : "en"),
    settingsUrl: settingsUrl(sub.unsubscribe_token, vi ? "vi" : "en"),
    postalAddress: env.MAIL_POSTAL_ADDRESS,
    cta: {
      label: vi ? "Xác nhận đăng ký" : "Confirm subscription",
      url: confirmUrl(sub.unsubscribe_token),
    },
  });
  return sendSubscriberEmail(env, {
    to: sub.email,
    from: digestFrom(env),
    subject,
    html,
    text,
    unsubscribeToken: sub.unsubscribe_token,
    lang: vi ? "vi" : "en",
  });
}

interface RequestedPrefs {
  lang: "en" | "vi";
  timezone: string;
  digest_size: number;
  mail_format: MailFormat;
  mail_font: MailFont;
  frequency: MailFrequency;
  weekly_day: WeeklyDay;
}

export function settingsChangeUrl(
  token: string,
  prefs: RequestedPrefs
): string {
  const params = new URLSearchParams({
    set_lang: prefs.lang,
    set_timezone: prefs.timezone,
    set_digest_size: String(prefs.digest_size),
    set_mail_format: prefs.mail_format,
    set_mail_font: prefs.mail_font,
    set_frequency: prefs.frequency,
    set_weekly_day: String(prefs.weekly_day),
  });
  return `${confirmUrl(token)}&${params.toString()}`;
}

export async function sendSettingsChangeEmail(
  env: Env,
  sub: { email: string; lang: string; unsubscribe_token: string },
  prefs: RequestedPrefs
): Promise<boolean> {
  const vi = sub.lang !== "en";
  const subject = vi
    ? "Xác nhận thay đổi cài đặt AI;DR"
    : "Confirm your AI;DR settings change";
  const settingsList = vi
    ? `- Ngôn ngữ: ${prefs.lang}\n- Múi giờ: ${prefs.timezone}\n- Tần suất: ${prefs.frequency === "weekly" ? `hằng tuần (${weekdayName(prefs.weekly_day, "vi")})` : "hằng ngày"}\n- Số tin: ${prefs.digest_size}\n- Định dạng: ${prefs.mail_format}\n- Phông tiêu đề: ${prefs.mail_font === "serif" ? "có chân" : "không chân"}\n`
    : `- Language: ${prefs.lang}\n- Timezone: ${prefs.timezone}\n- Frequency: ${prefs.frequency === "weekly" ? `weekly (${weekdayName(prefs.weekly_day, "en")})` : "daily"}\n- Stories: ${prefs.digest_size}\n- Format: ${prefs.mail_format}\n- Headline font: ${prefs.mail_font}\n`;
  const bodyMd = vi
    ? `Có người vừa đăng ký lại địa chỉ này với các cài đặt sau:\n\n${settingsList}\nBấm nút bên dưới để áp dụng. Nếu không phải bạn, cứ bỏ qua email này — cài đặt hiện tại sẽ giữ nguyên.\n`
    : `Someone just signed up this address again with these settings:\n\n${settingsList}\nClick the button below to apply them. If this wasn't you, ignore this email — your current settings stay as they are.\n`;
  const { html, text } = renderNoteEmail({
    subject,
    bodyMd,
    lang: vi ? "vi" : "en",
    unsubscribeUrl: unsubscribeUrl(sub.unsubscribe_token, vi ? "vi" : "en"),
    settingsUrl: settingsUrl(sub.unsubscribe_token, vi ? "vi" : "en"),
    postalAddress: env.MAIL_POSTAL_ADDRESS,
    cta: {
      label: vi ? "Áp dụng cài đặt" : "Apply settings",
      url: settingsChangeUrl(sub.unsubscribe_token, prefs),
    },
  });
  return sendSubscriberEmail(env, {
    to: sub.email,
    from: digestFrom(env),
    subject,
    html,
    text,
    unsubscribeToken: sub.unsubscribe_token,
    lang: vi ? "vi" : "en",
  });
}

export async function sendWelcomeEmail(
  env: Env,
  sub: {
    email: string;
    lang: string;
    unsubscribe_token: string;
    frequency?: string | null;
    weekly_day?: number | null;
  }
): Promise<boolean> {
  const vi = sub.lang !== "en";
  const weekly = normalizeMailFrequency(sub.frequency) === "weekly";
  const day = normalizeWeeklyDay(sub.weekly_day);
  const subject = vi
    ? "Bạn đã đăng ký AI;DR — aidr.today"
    : "You're subscribed to AI;DR — aidr.today";
  const bodyMd = weekly
    ? vi
      ? `Cảm ơn bạn đã đăng ký.\n\nMỗi sáng ${weekdayName(day, "vi")} (khoảng 7h theo giờ của bạn) chúng tôi gửi AI;DR Tuần Này — những tin AI đáng chú ý nhất của 7 ngày trước đó. Bạn có thể đổi ngày nhận hoặc chuyển sang bản tin hằng ngày trong phần cài đặt.\n`
      : `Thanks for subscribing.\n\nEvery ${weekdayName(day, "en")} morning (around 7:00 in your timezone) we send AI;DR Weekly — the stories that mattered most in the 7 days before. You can change the day or switch to the daily digest in your settings.\n`
    : vi
      ? "Cảm ơn bạn đã đăng ký.\n\nMỗi sáng (khoảng 7h theo giờ của bạn) chúng tôi gửi bản tin AI;DR — số tin theo cài đặt của bạn.\n"
      : "Thanks for subscribing.\n\nEach morning (around 7:00 in your timezone) we send the AI;DR digest — story count follows your settings.\n";
  const { html, text } = renderNoteEmail({
    subject,
    bodyMd,
    lang: vi ? "vi" : "en",
    unsubscribeUrl: unsubscribeUrl(sub.unsubscribe_token, vi ? "vi" : "en"),
    settingsUrl: settingsUrl(sub.unsubscribe_token, vi ? "vi" : "en"),
    postalAddress: env.MAIL_POSTAL_ADDRESS,
    cta: { label: vi ? "Mở aidr.today" : "Open aidr.today", url: SITE_URL },
  });
  return sendSubscriberEmail(env, {
    to: sub.email,
    from: digestFrom(env),
    subject,
    html,
    text,
    unsubscribeToken: sub.unsubscribe_token,
    lang: vi ? "vi" : "en",
  });
}

export function digestBulletsWithImages(
  bullets: TldrBulletLike[],
  rows: Array<{ id: string; image_url?: string | null }>
): TldrBulletLike[] {
  const byId = new Map<string, string>();
  for (const row of rows) {
    const url = canonicalizeMediaImageUrl(row.image_url);
    if (row.id && url) byId.set(row.id, url);
  }
  return bullets.map((bullet) => {
    const ids = [
      ...(bullet.item_ids ?? []),
      ...(bullet.item_id ? [bullet.item_id] : []),
    ];
    for (const id of ids) {
      const url = byId.get(id);
      if (url) return { ...bullet, image_url: url };
    }
    return bullet;
  });
}

interface BulletItemRow {
  id: string;
  image_url?: string | null;
  title?: string | null;
  title_vi?: string | null;
  category?: string | null;
  url?: string | null;
}

function sourceHost(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}

export function digestBulletsWithItems(
  bullets: TldrBulletLike[],
  rows: BulletItemRow[],
  lang: "en" | "vi"
): DigestBullet[] {
  const byId = new Map(rows.filter((r) => r.id).map((r) => [r.id, r]));
  return digestBulletsWithImages(bullets, rows).map((bullet) => {
    const ids = [
      ...(bullet.item_ids ?? []),
      ...(bullet.item_id ? [bullet.item_id] : []),
    ];
    const row = ids.map((id) => byId.get(id)).find(Boolean);
    if (!row) return bullet;
    const title = (lang === "en" ? row.title : row.title_vi)?.trim();
    const category = row.category?.trim();
    const source = sourceHost(row.url);
    return {
      ...bullet,
      ...(title ? { headline: title } : {}),
      ...(category ? { category: categoryLabel(category, lang) } : {}),
      ...(source ? { source } : {}),
    };
  });
}

async function loadBulletDetails(
  env: Pick<Env, "DB">,
  bullets: TldrBulletLike[],
  lang: "en" | "vi"
): Promise<DigestBullet[]> {
  const ids = [
    ...new Set(
      bullets.flatMap((bullet) => [
        ...(bullet.item_ids ?? []),
        ...(bullet.item_id ? [bullet.item_id] : []),
      ])
    ),
  ];
  if (ids.length === 0) return bullets;
  const placeholders = ids.map(() => "?").join(", ");
  try {
    const { results } = await env.DB.prepare(
      `SELECT i.id, i.image_url, i.title, t.title AS title_vi, i.category, i.url
       FROM items i
       LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
       WHERE i.id IN (${placeholders})`
    )
      .bind(...ids)
      .all<BulletItemRow>();
    return digestBulletsWithItems(bullets, results ?? [], lang);
  } catch (error) {
    console.warn("digest: bullet details lookup failed", error);
    return digestBulletsWithItems(bullets, [], lang);
  }
}

async function loadDigestVideos(
  env: Pick<Env, "DB">,
  start: string,
  end: string,
  lang: "en" | "vi"
): Promise<DigestVideo[]> {
  try {
    const { results } = await env.DB.prepare(
      `SELECT date, youtube_id, short_id, title, youtube_id_vi, short_id_vi, title_vi
       FROM day_videos WHERE date BETWEEN ? AND ? ORDER BY date DESC`
    )
      .bind(start, end)
      .all<{ date: string }>();
    return (results ?? []).flatMap((row) => {
      const video = parseDayVideoRow(row)[lang];
      const id = video?.youtube_id ?? video?.short_id;
      return id
        ? [{ date: row.date, youtubeId: id, title: video?.title ?? null }]
        : [];
    });
  } catch {
    return [];
  }
}

async function loadDailyVideo(
  env: Pick<Env, "DB">,
  date: string,
  lang: "en" | "vi"
): Promise<DigestVideo | null> {
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return null;
  const videos = await loadDigestVideos(env, shiftDate(date, -1), date, lang);
  return videos[0] ?? null;
}

export async function renderEditionEmail(
  env: Pick<Env, "DB" | "MAIL_POSTAL_ADDRESS">,
  edition: Pick<Edition, "date" | "lang" | "bullets">,
  unsubscribeToken: string,
  size: number,
  format: MailFormat,
  preloadedVideo?: DigestVideo | null,
  font?: MailFont
): Promise<{ subject: string; html: string; text: string }> {
  const lang = edition.lang === "en" ? "en" : "vi";
  const [bullets, video] = await Promise.all([
    loadBulletDetails(env, edition.bullets, lang),
    preloadedVideo === undefined
      ? loadDailyVideo(env, edition.date, lang)
      : preloadedVideo,
  ]);
  return buildDigestEmail(
    edition.date,
    bullets,
    edition.lang,
    unsubscribeToken,
    size,
    format,
    {
      video,
      font,
      postalAddress: env.MAIL_POSTAL_ADDRESS?.trim() || undefined,
    }
  );
}

export async function sendEmailLane(
  env: Env,
  lang: "en" | "vi",
  subscribers: SubscriberRow[],
  now: number,
  editions: Map<string, Edition | null>
): Promise<{ sent: number; failed: number; stampedDate: string | null }> {
  let sent = 0;
  let failed = 0;
  let stampedDate: string | null = null;
  const videos = new Map<string, DigestVideo | null>();
  for (const sub of subscribers) {
    if ((sub.lang === "en" ? "en" : "vi") !== lang) continue;
    if (normalizeMailFrequency(sub.frequency) === "weekly") continue;
    const { hour, date: localDate } = getLocalHourAndDate(now, sub.timezone);
    if (!shouldSendForSubscriber(sub, hour, localDate)) continue;

    try {
      const size = digestSizeFor(sub.digest_size);
      const format = normalizeMailFormat(sub.mail_format);
      const cacheKey = `${localDate}:${lang}:${size}`;
      let edition = editions.get(cacheKey);
      if (edition === undefined) {
        edition = await loadEdition(env, localDate, lang, size);
        editions.set(cacheKey, edition);
      }
      if (!edition) continue;
      const videoKey = `${edition.date}:${lang}`;
      let video = videos.get(videoKey);
      if (video === undefined) {
        video = await loadDailyVideo(env, edition.date, lang);
        videos.set(videoKey, video);
      }
      const { subject, html, text } = await renderEditionEmail(
        env,
        edition,
        sub.unsubscribe_token,
        size,
        format,
        video,
        normalizeMailFont(sub.mail_font)
      );
      const stamp = {
        column: "last_sent_date",
        email: sub.email,
        from: sub.last_sent_date,
        to: localDate,
      } as const;
      if (!(await claimStamp(env, stamp))) continue;
      const ok = await sendSubscriberEmail(env, {
        to: sub.email,
        from: digestFrom(env),
        subject,
        html,
        text,
        unsubscribeToken: sub.unsubscribe_token,
        lang,
        replyTo: env.EMAIL_REPLY_TO?.trim() || undefined,
      });
      if (ok) {
        await recordMailStat(env.DB, "sent", lang, now);
        sent++;
        stampedDate = edition.date;
        continue;
      }
      await releaseStamp(env, stamp);
    } catch (error) {
      console.error("daily digest send failed:", error);
    }
    failed++;
    await recordMailStat(env.DB, "failed", lang, now);
  }
  return { sent, failed, stampedDate };
}

interface SendStamp {
  column: "last_sent_date" | "last_weekly_sent";
  email: string;
  from: string | null;
  to: string;
}

async function swapStamp(
  env: Pick<Env, "DB">,
  { column, email }: SendStamp,
  expected: string | null,
  next: string | null
): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE subscribers SET ${column} = ? WHERE email = ? AND ${column} IS ?`
  )
    .bind(next, email, expected)
    .run();
  return result.meta.changes === 1;
}

const claimStamp = (env: Pick<Env, "DB">, stamp: SendStamp) =>
  swapStamp(env, stamp, stamp.from, stamp.to);

const releaseStamp = (env: Pick<Env, "DB">, stamp: SendStamp) =>
  swapStamp(env, stamp, stamp.to, stamp.from);

interface WeeklyMail {
  meta: WeeklyMailMeta;
  fallback: boolean;
  bullets: TldrBulletLike[];
}

interface WeeklyRow {
  start_date: string;
  end_date: string;
  item_ids: string;
  intro_en: string | null;
  intro_vi: string | null;
  stories_en: string;
  stories_vi: string;
  fallback: number;
}

async function loadWeeklyRow(
  env: Pick<Env, "DB">,
  endDate: string
): Promise<WeeklyRow | null> {
  const iso = isoWeekOfWindow(endDate);
  try {
    return iso
      ? await env.DB.prepare(
          `SELECT start_date, end_date, item_ids, intro_en, intro_vi,
             stories_en, stories_vi, fallback
           FROM weekly_snapshots WHERE week = ? LIMIT 1`
        )
          .bind(iso.week)
          .first<WeeklyRow>()
      : await env.DB.prepare(
          `SELECT start_date, end_date, item_ids, intro_en, intro_vi,
             stories_en, stories_vi, fallback
           FROM weekly_digests WHERE end_date = ? LIMIT 1`
        )
          .bind(endDate)
          .first<WeeklyRow>();
  } catch {
    return null;
  }
}

export async function loadWeeklyMail(
  env: Pick<Env, "DB">,
  endDate: string,
  lang: "en" | "vi",
  size: number
): Promise<WeeklyMail | null> {
  const row = await loadWeeklyRow(env, endDate);
  if (!row) return null;
  const lines = parseStoryLines(
    lang === "en" ? row.stories_en : row.stories_vi
  );
  const bullets = parseJsonArray(row.item_ids)
    .filter((id): id is string => typeof id === "string" && lines.has(id))
    .slice(0, size)
    .map((id) => ({ text: lines.get(id) ?? "", item_id: id, item_ids: [id] }));
  if (bullets.length === 0) return null;
  const iso = isoWeekOfWindow(endDate);
  return {
    meta: {
      week: iso?.week ?? null,
      issue: iso?.issue ?? null,
      start_date: row.start_date,
      end_date: row.end_date,
      intro: (lang === "en" ? row.intro_en : row.intro_vi)?.trim() || null,
    },
    fallback: row.fallback === 1,
    bullets,
  };
}

export async function latestWeeklyEndDate(
  env: Pick<Env, "DB">
): Promise<string | null> {
  let latest: string | null = null;
  for (const sql of [
    "SELECT MAX(end_date) AS d FROM weekly_digests",
    "SELECT MAX(end_date) AS d FROM weekly_snapshots",
  ]) {
    try {
      const row = await env.DB.prepare(sql).first<{ d: string | null }>();
      if (row?.d && (!latest || row.d > latest)) latest = row.d;
    } catch {}
  }
  return latest;
}

export async function renderWeeklyEmail(
  env: Pick<Env, "DB" | "MAIL_POSTAL_ADDRESS">,
  mail: WeeklyMail,
  lang: "en" | "vi",
  unsubscribeToken: string,
  format: MailFormat,
  preloadedVideos?: DigestVideo[],
  font?: MailFont
): Promise<{ subject: string; html: string; text: string }> {
  const [bullets, videos] = await Promise.all([
    loadBulletDetails(env, mail.bullets, lang),
    preloadedVideos ??
      loadDigestVideos(env, mail.meta.start_date, mail.meta.end_date, lang),
  ]);
  return buildDigestEmail(
    mail.meta.end_date,
    bullets,
    lang,
    unsubscribeToken,
    bullets.length,
    format,
    {
      postalAddress: env.MAIL_POSTAL_ADDRESS?.trim() || undefined,
      font,
      weekly: mail.meta,
      weekVideos: [...videos].reverse(),
    }
  );
}

export async function sendWeeklyLane(
  env: Env,
  subscribers: SubscriberRow[],
  now: number
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  const mails = new Map<string, WeeklyMail | null>();
  const weekVideos = new Map<string, DigestVideo[]>();
  for (const sub of subscribers) {
    if (normalizeMailFrequency(sub.frequency) !== "weekly") continue;
    const { hour, date: localDate } = getLocalHourAndDate(now, sub.timezone);
    if (!shouldSendWeeklyForSubscriber(sub, hour, localDate)) continue;
    const lang = sub.lang === "en" ? "en" : "vi";
    const size = digestSizeFor(sub.digest_size);
    const { end } = digestWindow(localDate);
    const key = `${end}:${lang}:${size}`;
    let mail = mails.get(key);
    if (mail === undefined) {
      mail = await loadWeeklyMail(env, end, lang, size);
      mails.set(key, mail);
    }
    if (!mail) continue;
    if (
      !shouldSendWeeklyForSubscriber(sub, hour, localDate, {
        fallback: mail.fallback,
      })
    ) {
      continue;
    }
    try {
      let videos = weekVideos.get(key);
      if (videos === undefined) {
        videos = await loadDigestVideos(
          env,
          mail.meta.start_date,
          mail.meta.end_date,
          lang
        );
        weekVideos.set(key, videos);
      }
      const { subject, html, text } = await renderWeeklyEmail(
        env,
        mail,
        lang,
        sub.unsubscribe_token,
        normalizeMailFormat(sub.mail_format),
        videos,
        normalizeMailFont(sub.mail_font)
      );
      const stamp = {
        column: "last_weekly_sent",
        email: sub.email,
        from: sub.last_weekly_sent ?? null,
        to: end,
      } as const;
      if (!(await claimStamp(env, stamp))) continue;
      const ok = await sendSubscriberEmail(env, {
        to: sub.email,
        from: digestFrom(env),
        subject,
        html,
        text,
        unsubscribeToken: sub.unsubscribe_token,
        lang,
        replyTo: env.EMAIL_REPLY_TO?.trim() || undefined,
      });
      if (ok) {
        await recordMailStat(env.DB, "sent", lang, now);
        sent++;
        continue;
      }
      await releaseStamp(env, stamp);
    } catch (error) {
      console.error("weekly digest send failed:", error);
    }
    failed++;
    await recordMailStat(env.DB, "failed", lang, now);
  }
  return { sent, failed };
}

export async function previewDigestEmail(
  env: Env,
  to: string
): Promise<Record<string, string>> {
  const { date } = getLocalHourAndDate(Date.now(), DEFAULT_TIMEZONE);
  const out: Record<string, string> = {};
  for (const lang of ["vi", "en"] as const) {
    const size = digestSizeFor(null);
    const edition = await loadEdition(env, date, lang, size);
    if (!edition) {
      out[lang] = `no ${lang} edition for ${date}`;
      continue;
    }
    const { subject, html, text } = await renderEditionEmail(
      env,
      edition,
      "preview",
      size,
      normalizeMailFormat(null)
    );
    const ok = await sendSubscriberEmail(env, {
      to,
      from: digestFrom(env),
      subject: `[preview] ${subject}`,
      html,
      text,
      unsubscribeToken: "preview",
      lang,
      replyTo: env.EMAIL_REPLY_TO?.trim() || undefined,
    });
    out[lang] = ok ? "sent" : "failed";
  }
  return out;
}

export async function sendDailyTldr(env: Env): Promise<number> {
  if (!env.EMAIL) {
    console.error("EMAIL binding not configured; skipping daily digest");
    return 0;
  }
  await ensureMailSchema(env.DB);

  const { results: subscribers } = await env.DB.prepare(
    "SELECT email, lang, unsubscribe_token, timezone, last_sent_date, digest_size, mail_format, mail_font, frequency, last_weekly_sent, weekly_day FROM subscribers WHERE confirmed = 1"
  ).all<SubscriberRow>();

  if (!subscribers || subscribers.length === 0) return 0;

  const now = Date.now();
  const editions = new Map<string, Edition | null>();
  const en = await sendEmailLane(env, "en", subscribers, now, editions);
  const vi = await sendEmailLane(env, "vi", subscribers, now, editions);
  const weekly = await sendWeeklyLane(env, subscribers, now);
  const emailsSent = en.sent + vi.sent + weekly.sent;
  const failed = en.failed + vi.failed + weekly.failed;
  const stampedDate = en.stampedDate ?? vi.stampedDate;
  console.info("email-digest", {
    en: en.sent,
    vi: vi.sent,
    weekly: weekly.sent,
    failed,
  });
  if (failed > 0) {
    console.error(`email-digest failed for ${failed} subscriber(s)`);
    await reportDeliveryFailure(
      env,
      `email digest failed for ${failed} subscriber(s)`,
      { channel: "email", kind: "digest", failed: String(failed) }
    );
  }

  if (stampedDate) {
    await env.DB.prepare(
      "UPDATE tldr_snapshots SET sent_at = COALESCE(sent_at, ?) WHERE date = ?"
    )
      .bind(now, stampedDate)
      .run();
  }

  return emailsSent;
}
