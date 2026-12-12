import { dayArchivePath } from "../../src/lib/day-archive.js";
import { youtubeThumbnailUrl } from "../../src/lib/day-video.js";
import { DEFAULT_LANG } from "../../src/lib/lang.js";
import { absoluteSiteUrl, withSiteLang } from "../../src/lib/locale-url.js";
import { dayOgPublicUrl, dayOgStaticKey } from "../../src/lib/og-cache.js";
import { SITE_URL } from "../../src/lib/site.js";
import { storyPath } from "../../src/lib/slug.js";
import type { Lang } from "../../src/lib/types.js";
import { reportDeliveryFailure } from "../bugsink.js";
import { redactUrlForLog } from "../enrich.js";
import {
  canonicalizeMediaImageUrl,
  canonicalizeMediaUrl,
  primaryThumbnailUrl,
  storyImageIssue,
} from "../media.js";
import { TELEGRAM_IV_LIMITS } from "../telegram-iv.js";
import { stripTrailingAttribution } from "../translation-terms.js";
import type { Env } from "../types.js";
import {
  digestCampaign,
  postContent,
  STORY_CAMPAIGN,
  withUtm,
} from "../utm.js";
import { escapeHtml } from "./alert.js";
import { digestPage } from "./day-card.js";
import { fitClauses, fitText, fitWords } from "./fit-text.js";
import {
  stripLeadingByline,
  withoutRestatedHeadline,
} from "./headline-repeat.js";
import { captionSummaryFor, readsAsSourceCopy } from "./story-summary.js";
import {
  isHostFetchRejection,
  isMediaHostRejected,
  markMediaHostRejected,
  shouldAlertOnce,
} from "./telegram-host-health.js";
import {
  checkTelegramMedia,
  imageVerdict,
  previewVerdict,
  type TelegramPostKind,
} from "./telegram-media-guard.js";
import { downloadPhoto, isUrlFetchRejection } from "./telegram-photo-upload.js";
import {
  type DailyDigest,
  type DigestBullet,
  isSubrequestLimitError,
  type Notifier,
  type SendResult,
  type StoryPayload,
  type StoryPostKind,
} from "./types.js";
import { buildVideoAlbumMedia, planVideoDelivery } from "./video.js";

export { escapeHtml };

/** Telegram message hard limit is 4096 chars after entity parsing; keep
 *  headroom. */
const MESSAGE_CAP = 4000;
export const DIGEST_STORIES = 6;
/** Telegram caption hard limit is 1024 chars (TELEGRAM_IV_LIMITS.captionChars);
 *  the title and meta line are part of the same caption, so the summary cap
 *  is computed from whatever is left. The readable cap is 300: a post that
 *  fits one phone screen is read, and a screenshot of it is legible. The
 *  summary is written to this budget and, if still over, trimmed to whole
 *  sentences (`fitText`), the same rule for photo, album and text posts. */
const CAPTION_SUMMARY_CAP = 300;

interface LinkPreviewOptions {
  is_disabled?: boolean;
  prefer_small_media?: boolean;
  prefer_large_media?: boolean;
  show_above_text?: boolean;
}

/**
 * The four Bot API flags, and why this adapter sets the one it sets.
 *
 * - `is_disabled` — SET on story photo captions. Their links are HTML `<a>`
 *   entities and inline buttons; a preview would double the photo with
 *   whichever link Telegram picked, so it is turned off explicitly.
 * - `url` — a story that goes out as text (no usable image) pins its preview
 *   to the publisher page (`storyTextLinkPreview`), so Telegram fetches the
 *   publisher's own og:image and the reader still sees a real picture. The
 *   digest pins its preview to the day card image (`digestLinkPreview`).
 *   A story whose publisher URL cannot be previewed (empty after
 *   canonicalization, a private host) sets `is_disabled` instead and still
 *   posts: the aidr permalink would preview the share card.
 * - `prefer_small_media` — not set. There is no small-media affordance to
 *   prefer.
 * - `prefer_large_media` / `show_above_text` — set on every pinned preview
 *   (digest and story text), so the preview reads like a photo post: image
 *   first, full width, then the text.
 *
 * The first-party share card (`/api/og/{id8}.png`) is never a story's media:
 * not the photo, not a retry, not the text preview. It is a text graphic,
 * and `checkTelegramMedia` rejects it on every story call.
 */
export function digestDayUrl(
  digest: Pick<DailyDigest, "date" | "lang">,
  content: TelegramSlot = "button"
) {
  return withTelegramUtm(
    new URL(dayArchivePath(digest.date), SITE_URL).toString(),
    digest.lang,
    digestCampaign(digest.date),
    content
  );
}

export function digestLinkPreview(
  digest: Pick<DailyDigest, "date" | "lang">,
  version?: string,
  staticCardUrl?: string
): LinkPreviewOptions & { url: string } {
  return {
    url: version
      ? (staticCardUrl ?? digestCardUrl(digest, version))
      : digestDayUrl(digest, "preview"),
    prefer_large_media: true,
    show_above_text: true,
  };
}
async function staticDigestCardUrl(
  env: Pick<Env, "OG_CACHE">,
  digest: Pick<DailyDigest, "date" | "lang">,
  version?: string
): Promise<string | undefined> {
  if (!version || !env.OG_CACHE) return undefined;
  const key = dayOgStaticKey(digest.date, digest.lang, version);
  const found = await env.OG_CACHE.head(key).catch(() => null);
  return found ? dayOgPublicUrl(digest.date, digest.lang, version) : undefined;
}

export interface FallbackReason {
  code: string;
  host?: string;
  detail?: string;
}

const HOST_FIRST = new Set(["sendVideo", "sendMediaGroup(video)"]);

export function fallbackReasonText({
  code,
  host,
  detail,
}: FallbackReason): string {
  if (HOST_FIRST.has(code)) return `${code}@${host}:${detail}`;
  const why = detail === undefined ? "" : `:${detail}`;
  return `${code}${why}${host === undefined ? "" : `@${host}`}`;
}

function isMediaDefect(reason: FallbackReason): boolean {
  return (
    reason.code.startsWith("preview:") || reason.code === "video:plan_failed"
  );
}

export function storyTextLinkPreview(
  story: Pick<StoryPayload, "url">
): LinkPreviewOptions {
  const pinned = {
    url: story.url,
    prefer_large_media: true,
    show_above_text: true,
  };
  return previewVerdict("story", pinned).ok ? pinned : { is_disabled: true };
}
export const STORY_PHOTO_LINK_PREVIEW: LinkPreviewOptions = {
  is_disabled: true,
};

type TelegramSlot = "button" | "link" | "preview";

export function withTelegramUtm(
  url: string,
  lang: Lang,
  campaign: string,
  content: TelegramSlot | `${TelegramSlot}-${string}`
): string {
  return withUtm(withSiteLang(url, lang), {
    source: "telegram",
    medium: "social",
    campaign,
    content,
  });
}

export function storyUrl(
  story: Pick<StoryPayload, "id">,
  lang: Lang = DEFAULT_LANG
): string {
  return new URL(storyPath(story, lang), SITE_URL).toString();
}

export function digestCardUrl(
  digest: Pick<DailyDigest, "date" | "lang">,
  version?: string
) {
  const url = new URL(
    absoluteSiteUrl(`/api/og/date/${digest.date}.png`, digest.lang)
  );
  if (version) url.searchParams.set("v", version);
  return url.toString();
}

const MIN_HIGHLIGHT_CHARS = 32;

export function fitHighlightDigest(
  digest: DailyDigest,
  cap = MESSAGE_CAP
): DailyDigest {
  if (digest.bullets.length === 0) return digest;
  const overhead = digest.bullets.reduce(
    (sum, b) => sum + 2 + digestMark(b).length + 1 + (b.url ? 2 : 0),
    0
  );
  const room = cap - digestHeadline(digest).length - overhead;
  const bullets = digest.bullets.map((bullet) => ({
    ...bullet,
    text: bullet.text.replace(/\s+/g, " ").trim(),
  }));
  const total = () => bullets.reduce((sum, b) => sum + b.text.length, 0);
  while (total() > room) {
    let pick = -1;
    let gain = 0;
    bullets.forEach((bullet, i) => {
      const saved = bullet.lead ? bullet.text.length - bullet.lead.length : 0;
      if (saved > gain) {
        gain = saved;
        pick = i;
      }
    });
    if (pick < 0) break;
    bullets[pick] = { ...bullets[pick], text: bullets[pick].lead as string };
    bullets[pick].lead = undefined;
  }
  if (total() > room) {
    let ceiling = Math.max(
      MIN_HIGHLIGHT_CHARS,
      ...bullets.map((b) => b.text.length)
    );
    while (
      ceiling > MIN_HIGHLIGHT_CHARS &&
      bullets.reduce((sum, b) => sum + Math.min(b.text.length, ceiling), 0) >
        room
    ) {
      ceiling--;
    }
    for (const bullet of bullets) {
      if (bullet.text.length > ceiling) {
        bullet.text = fitWords(bullet.text, ceiling) || bullet.text;
      }
    }
  }
  return {
    ...digest,
    bullets: bullets.map(({ lead: _lead, ...bullet }) => bullet),
  };
}

const CATEGORY_MARKS: Record<string, string> = {
  agents: "🤖",
  chips: "🔌",
  data: "📊",
  frameworks: "🧩",
  funding: "💰",
  industry: "🏢",
  infra: "🏗️",
  legal: "⚖️",
  models: "🧠",
  opensource: "🔓",
  "open source": "🔓",
  products: "📱",
  regulation: "🏛️",
  releases: "🚀",
  research: "🔬",
  tools: "🛠️",
};

export function digestMark(bullet: DigestBullet): string {
  if (bullet.emoji) return bullet.emoji;
  const key = bullet.category?.trim().toLowerCase() ?? "";
  return CATEGORY_MARKS[key] ?? "📰";
}

function digestHeadline(digest: Pick<DailyDigest, "date" | "lang">): string {
  return digest.lang === "en"
    ? `AI news today — ${digest.date}`
    : `AI hôm nay có gì — ${digest.date}`;
}

export function buildDigestMessage(
  digest: DailyDigest,
  visibleCap = MESSAGE_CAP
): string {
  const label = digestHeadline(digest);
  const lines: string[] = [`<b>${label}</b>`];
  let length = label.length;
  for (const bullet of digest.bullets) {
    const mark = digestMark(bullet);
    const text = escapeHtml(bullet.text);
    const safeUrl = bullet.url ? canonicalizeMediaUrl(bullet.url) : null;
    const line = safeUrl
      ? `${mark} ${text} <a href="${escapeHtml(withTelegramUtm(safeUrl, digest.lang, digestCampaign(digest.date), "link"))}">→</a>`
      : `${mark} ${text}`;
    const size = `${mark} ${bullet.text}${safeUrl ? " →" : ""}`.length;
    if (length + size + 2 > visibleCap) break;
    lines.push(line);
    length += size + 2;
  }
  return lines.join("\n\n");
}

export function buildDigestReplyMarkup(
  digest: Pick<DailyDigest, "date" | "lang">,
  youtubeId?: string | null
): object {
  const lang = digest.lang;
  const site = {
    text:
      lang === "en"
        ? "Read the full digest on aidr.today →"
        : "Xem đầy đủ trên aidr.today →",
    url: digestDayUrl(digest),
  };
  return {
    inline_keyboard: [
      [site],
      ...(youtubeId
        ? [
            [
              {
                text: "▶ YouTube",
                url: dayVideoButtonUrl(youtubeId, digest.date),
              },
            ],
          ]
        : []),
    ],
  };
}

export async function editDigestReplyMarkup(
  env: Env,
  chatId: string,
  messageId: string,
  digest: Pick<DailyDigest, "date" | "lang">,
  youtubeId: string | null
): Promise<SendResult> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token)
    return { status: "rejected", error: "TELEGRAM_BOT_TOKEN is not set" };
  const res = await callTelegram("digest", token, "editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: Number(messageId),
    reply_markup: buildDigestReplyMarkup(digest, youtubeId),
  });
  if (res.ok || /message is not modified/i.test(res.description ?? "")) {
    return { status: "sent", messageId };
  }
  return sendFailure(res);
}

export interface PreparedStoryPost {
  story: StoryPayload;
  caption: string;
  replyMarkup: object;
}

export async function prepareStoryPost(
  env: Env,
  payload: StoryPayload
): Promise<PreparedStoryPost | { withheld: string }> {
  const caption_summary = await captionSummaryFor(
    env,
    payload,
    storySummaryBudget(payload, albumLinkReserve(payload.lang))
  );
  if (
    !caption_summary &&
    payload.lang === "vi" &&
    readsAsSourceCopy(payload.summary ?? "", "vi")
  ) {
    return {
      withheld:
        "withheld: the summary reads as source copy and has no clean rewrite",
    };
  }
  const story = caption_summary ? { ...payload, caption_summary } : payload;
  return {
    story,
    caption: buildStoryCaption(story),
    replyMarkup: buildStoryReplyMarkup(story),
  };
}

export function storyPostCaption(
  kind: StoryPostKind,
  post: PreparedStoryPost
): string {
  return kind === "album" ? buildAlbumCaption(post.story) : post.caption;
}

export async function editStoryCaption(
  env: Env,
  chatId: string,
  messageId: string,
  kind: StoryPostKind,
  post: PreparedStoryPost
): Promise<SendResult> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token)
    return { status: "rejected", error: "TELEGRAM_BOT_TOKEN is not set" };
  const target = { chat_id: chatId, message_id: Number(messageId) };
  const caption = storyPostCaption(kind, post);
  const res =
    kind === "text"
      ? await callTelegram("story", token, "editMessageText", {
          ...target,
          text: caption,
          parse_mode: "HTML",
          reply_markup: post.replyMarkup,
          link_preview_options: storyTextLinkPreview(post.story),
        })
      : await callTelegram("story", token, "editMessageCaption", {
          ...target,
          caption,
          parse_mode: "HTML",
          ...(kind === "album" ? {} : { reply_markup: post.replyMarkup }),
        });
  if (res.ok || /message is not modified/i.test(res.description ?? "")) {
    return { status: "sent", messageId, post: { kind, caption } };
  }
  return sendFailure(res);
}

const CAPTION_TITLE_CAP = 140;
const GALLERY_PHOTO_ATTEMPTS = 3;

function captionTitle(title: string): { text: string; cut: boolean } {
  const spaced = title.replace(/\s+/g, " ").trim();
  const clean = stripTrailingAttribution(spaced) || spaced;
  const text =
    fitClauses(clean, CAPTION_TITLE_CAP) ||
    fitWords(clean, CAPTION_TITLE_CAP) ||
    `${clean.slice(0, CAPTION_TITLE_CAP - 1)}…`;
  return { text, cut: text !== clean };
}

export function storySummaryBudget(
  story: StoryPayload,
  reservedVisible = 0
): number {
  const title = `<b>${escapeHtml(captionTitle(story.title).text)}</b>`;
  const meta = storyMetaLine(story);
  const used =
    title.length + (meta ? 2 + meta.length : 0) + 2 + reservedVisible;
  return Math.min(CAPTION_SUMMARY_CAP, TELEGRAM_IV_LIMITS.captionChars - used);
}

export function buildStoryCaption(
  story: StoryPayload,
  reservedVisible = 0
): string {
  const title = captionTitle(story.title);
  const parts = [`<b>${escapeHtml(title.text)}</b>`];
  const meta = storyMetaLine(story);
  const summaryCap = storySummaryBudget(story, reservedVisible);
  const text = story.caption_summary || story.summary || "";
  const source =
    withoutRestatedHeadline(story.title, text) ||
    (title.cut ? stripLeadingByline(text) : "");
  if (source && summaryCap > 1) {
    const summary = fitText(source, summaryCap);
    if (summary) parts.push(escapeHtml(summary));
  }
  if (meta) parts.push(meta);
  return parts.join("\n\n");
}

function albumReadLabel(lang: Lang): string {
  return lang === "en" ? "Read →" : "Đọc bài →";
}

function albumLinkReserve(lang: Lang): number {
  return "\n\n".length + albumReadLabel(lang).length;
}

export function buildAlbumCaption(story: StoryPayload): string {
  const caption = buildStoryCaption(story, albumLinkReserve(story.lang));
  const href = escapeHtml(
    withTelegramUtm(
      storyUrl(story, story.lang),
      story.lang,
      STORY_CAMPAIGN,
      postContent("link", story.id)
    )
  );
  const label = escapeHtml(albumReadLabel(story.lang));
  return `${caption}\n\n<a href="${href}">${label}</a>`;
}

function storyMetaLine(story: StoryPayload): string {
  const meta: string[] = [];
  if (story.category)
    meta.push(`#${story.category.replace(/[^a-z0-9_]/gi, "_")}`);
  if (story.points > 0) meta.push(`▲ ${story.points}`);
  if (story.comments > 0) meta.push(`💬 ${story.comments}`);
  const extra = extraImageLine(story);
  if (extra) meta.push(extra);
  return meta.join("  ·  ");
}

export const TELEGRAM_ALBUM_CAP = 10;

export function storyImageCount(story: StoryPayload): number {
  const gallery = galleryImageUrls(story, Infinity);
  if (gallery.length > 0) return gallery.length;
  return story.image_url ? 1 : 0;
}

function extraImageLine(story: StoryPayload): string {
  const { gallery } = resolveStoryMedia(story);
  const extra = Math.max(0, storyImageCount(story) - gallery.length);
  if (extra < 1) return "";
  return story.lang === "en" ? `📎 +${extra} more` : `📎 +${extra} ảnh nữa`;
}

export function buildStoryReplyMarkup(story: StoryPayload): object {
  return {
    inline_keyboard: [
      [
        {
          text: story.lang === "en" ? "Read →" : "Đọc bài →",
          url: withTelegramUtm(
            storyUrl(story, story.lang),
            story.lang,
            STORY_CAMPAIGN,
            postContent("button", story.id)
          ),
        },
      ],
    ],
  };
}

export interface StoryMedia {
  gallery: string[];
  dropped: FallbackReason[];
}

function galleryImageUrls(story: StoryPayload, cap = TELEGRAM_ALBUM_CAP) {
  const urls: string[] = [];
  const push = (raw: string | null | undefined) => {
    const url = canonicalizeMediaImageUrl(raw);
    if (!url || urls.includes(url) || urls.length >= cap) return;
    urls.push(url);
  };
  for (const asset of story.media_manifest?.assets ?? []) {
    if (asset.type === "image") push(asset.url);
    else push(asset.poster_url);
  }
  if (urls.length === 0) {
    push(primaryThumbnailUrl(story.media_manifest, story.image_url, story.url));
  }
  return urls;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "invalid";
  }
}

export function resolveStoryMedia(story: StoryPayload): StoryMedia {
  const media: StoryMedia = { gallery: [], dropped: [] };
  for (const found of galleryImageUrls(story, Number.POSITIVE_INFINITY)) {
    const url = found.replace(/^http:/i, "https:");
    const verdict = imageVerdict("story", url);
    const quality = storyImageIssue(url);
    if (!verdict.ok)
      media.dropped.push({ code: verdict.reason, host: hostOf(url) });
    else if (quality) {
      media.dropped.push({ code: `image:${quality}`, host: hostOf(url) });
    } else if (isMediaHostRejected(hostOf(url))) {
      media.dropped.push({ code: "image:host_rejected", host: hostOf(url) });
    } else if (media.gallery.length < TELEGRAM_ALBUM_CAP)
      media.gallery.push(url);
  }
  return media;
}

export function storyPhotoUrls(story: StoryPayload): string[] {
  return resolveStoryMedia(story).gallery;
}

export function storyPhotoUrl(story: StoryPayload): string | null {
  return storyPhotoUrls(story)[0] ?? null;
}

async function sendVideoStory(
  token: string,
  chatId: string,
  story: StoryPayload,
  caption: string,
  replyMarkup: object,
  fallback: FallbackReason[] = []
): Promise<SendResult | null> {
  if (!story.media_manifest?.assets?.some((asset) => asset.type === "video")) {
    return null;
  }
  let plan: Awaited<ReturnType<typeof planVideoDelivery>>;
  const skips: string[] = [];
  try {
    plan = await planVideoDelivery(story, skips);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    fallback.push({ code: "video:plan_failed", detail: message });
    console.error(`telegram video plan failed for ${story.id}: ${message}`);
    return null;
  }
  if (!plan) {
    const codes = skips.length > 0 ? skips : ["video:none_sendable"];
    fallback.push(...codes.map((code) => ({ code })));
    return null;
  }
  const planHosts = (
    plan.method === "sendVideo"
      ? [plan.video.url]
      : plan.items.map((item) =>
          item.type === "video" ? item.video.url : item.url
        )
  ).map(hostOf);
  const knownBad = planHosts.find(isMediaHostRejected);
  if (knownBad) {
    fallback.push({ code: "video:host_rejected", host: knownBad });
    return null;
  }
  if (plan.method === "sendVideo") {
    const res = await callTelegram("story", token, "sendVideo", {
      chat_id: chatId,
      video: plan.video.url,
      duration: plan.video.durationSeconds,
      supports_streaming: true,
      ...(plan.thumbnail ? { thumbnail: plan.thumbnail } : {}),
      caption,
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    });
    if (res.ok) {
      return {
        status: "sent",
        messageId: telegramMessageId(res.result),
        post: { kind: "video", caption },
      };
    }
    if (res.ambiguous || res.budgetExhausted) return sendFailure(res);
    if (isHostFetchRejection(res.description)) {
      markMediaHostRejected(hostOf(plan.video.url));
    }
    fallback.push({
      code: "sendVideo",
      host: hostOf(plan.video.url),
      detail: res.description ?? "unknown",
    });
    console.error(
      `telegram sendVideo failed for ${story.id}: ${res.description}; falling back`
    );
    return null;
  }
  const albumCaption = buildAlbumCaption(story);
  const res = await callTelegram("story", token, "sendMediaGroup", {
    chat_id: chatId,
    media: buildVideoAlbumMedia(plan.items, albumCaption),
  });
  if (res.ambiguous || res.budgetExhausted) return sendFailure(res);
  if (!res.ok) {
    const hosts = plan.items.map((item) =>
      hostOf(item.type === "video" ? item.video.url : item.url)
    );
    if (isHostFetchRejection(res.description)) {
      for (const host of hosts) markMediaHostRejected(host);
    }
    fallback.push({
      code: "sendMediaGroup(video)",
      host: hosts.join(","),
      detail: res.description ?? "unknown",
    });
    console.error(
      `telegram video sendMediaGroup failed for ${story.id}: ${res.description}; falling back`
    );
    return null;
  }
  return {
    status: "sent",
    messageId: telegramMessageId(res.result),
    post: { kind: "album", caption: albumCaption },
  };
}

export const TELEGRAM_TEXT_TIMEOUT_MS = 15_000;
export const TELEGRAM_MEDIA_TIMEOUT_MS = 45_000;

const MEDIA_METHODS = new Set(["sendPhoto", "sendMediaGroup", "sendVideo"]);

export function telegramTimeoutMs(method: string): number {
  return MEDIA_METHODS.has(method)
    ? TELEGRAM_MEDIA_TIMEOUT_MS
    : TELEGRAM_TEXT_TIMEOUT_MS;
}

interface TelegramResponse {
  ok: boolean;
  ambiguous?: boolean;
  budgetExhausted?: boolean;
  error_code?: number;
  result?: { message_id?: number } | Array<{ message_id?: number }>;
  description?: string;
}

function telegramMessageId(result: TelegramResponse["result"]): string {
  const message = Array.isArray(result) ? result[0] : result;
  return String(message?.message_id ?? "");
}

function sendFailure(res: TelegramResponse): SendResult {
  const error = res.description ?? "unknown";
  if (res.ambiguous) return { status: "unknown", error };
  if (res.budgetExhausted) return { status: "deferred", error };
  return { status: "rejected", error };
}

async function callTelegram(
  kind: TelegramPostKind,
  token: string,
  method: string,
  body: Record<string, unknown>,
  timeoutMs = telegramTimeoutMs(method)
): Promise<TelegramResponse> {
  const verdict = checkTelegramMedia(kind, method, body);
  if (!verdict.ok) {
    console.warn(
      JSON.stringify({
        event: "telegram_media_guard",
        kind,
        method,
        reason: verdict.reason,
      })
    );
    return { ok: false, description: `media guard: ${verdict.reason}` };
  }
  return postToTelegram(token, method, {
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs,
  });
}

function uploadTelegramPhoto(
  token: string,
  fields: Record<string, unknown>,
  photo: { blob: Blob; filename: string }
): Promise<TelegramResponse> {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.set(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  form.set("photo", photo.blob, photo.filename);
  return postToTelegram(token, "sendPhoto", {
    body: form,
    timeoutMs: TELEGRAM_MEDIA_TIMEOUT_MS,
  });
}

async function postToTelegram(
  token: string,
  method: string,
  request: { headers?: HeadersInit; body: BodyInit; timeoutMs: number }
): Promise<TelegramResponse> {
  let status: number;
  let raw: string;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: request.headers,
      body: request.body,
      signal: AbortSignal.timeout(request.timeoutMs),
    });
    status = res.status;
    raw = await res.text();
  } catch (error) {
    if (isSubrequestLimitError(error)) {
      return {
        ok: false,
        budgetExhausted: true,
        description: error instanceof Error ? error.message : String(error),
      };
    }
    return {
      ok: false,
      ambiguous: true,
      description: `no answer from Telegram: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  try {
    const parsed = JSON.parse(raw) as TelegramResponse | null;
    if (parsed?.ok === false && parsed.error_code === 429) {
      return {
        ok: false,
        budgetExhausted: true,
        description: parsed.description,
      };
    }
    if (typeof parsed?.ok === "boolean") return parsed;
  } catch {}
  return {
    ok: false,
    ambiguous: true,
    description: `HTTP ${status}: ${raw.slice(0, 200)}`,
  };
}

export function telegramChatId(
  env: Env,
  lang: Lang
): { id: string; source: string } {
  if (lang === "en") {
    const id = env.TELEGRAM_EN_CHAT_ID?.trim() ?? "";
    return { id, source: "TELEGRAM_EN_CHAT_ID" };
  }
  const next = env.TELEGRAM_VI_CHAT_ID?.trim() ?? "";
  if (next) return { id: next, source: "TELEGRAM_VI_CHAT_ID" };
  const legacy = env.TELEGRAM_CHAT_ID?.trim() ?? "";
  return { id: legacy, source: "TELEGRAM_CHAT_ID" };
}

function telegramEnabled(env: Env, lang: Lang): boolean {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const chat = telegramChatId(env, lang);
  if (chat.id && !token) {
    throw new Error(`${chat.source} is set but TELEGRAM_BOT_TOKEN is missing`);
  }
  return Boolean(token && chat.id);
}

function telegramChannel(options: {
  id: string;
  lang: Lang;
  chatId: (env: Env) => string;
  enabled: (env: Env) => boolean;
}): Notifier {
  return {
    id: options.id,
    lang: options.lang,
    target: options.chatId,
    enabled: options.enabled,
    postsDigestHighlight: true,

    async sendDigest(env: Env, digest: DailyDigest): Promise<SendResult> {
      const token = env.TELEGRAM_BOT_TOKEN as string;
      const chatId = options.chatId(env);
      const page = await digestPage(env, digest);
      const shown = {
        ...page.digest,
        bullets: page.digest.bullets.slice(0, DIGEST_STORIES),
      };
      const res = await callTelegram(
        "digest",
        token,
        "sendMessage",
        {
          chat_id: chatId,
          text: buildDigestMessage(fitHighlightDigest(shown)),
          parse_mode: "HTML",
          reply_markup: buildDigestReplyMarkup(digest, page.youtubeId),
          link_preview_options: digestLinkPreview(
            digest,
            page.version,
            await staticDigestCardUrl(env, digest, page.version)
          ),
        },
        TELEGRAM_MEDIA_TIMEOUT_MS
      );
      if (!res.ok) return sendFailure(res);
      return { status: "sent", messageId: telegramMessageId(res.result) };
    },

    async sendStory(env: Env, payload: StoryPayload): Promise<SendResult> {
      const token = env.TELEGRAM_BOT_TOKEN as string;
      const chatId = options.chatId(env);
      const prepared = await prepareStoryPost(env, payload);
      if ("withheld" in prepared) {
        return { status: "withheld", error: prepared.withheld };
      }
      const { story, caption, replyMarkup } = prepared;
      const { gallery, dropped } = resolveStoryMedia(story);

      const fallback: FallbackReason[] = dropped.map((reason) => ({
        ...reason,
        code: `gallery:${reason.code}`,
      }));
      const video = await sendVideoStory(
        token,
        chatId,
        story,
        caption,
        replyMarkup,
        fallback
      );
      if (video) return video;
      const result = await sendPhotoOrText();
      if (fallback.length === 0) return result;
      const reasons = fallback.map(fallbackReasonText);
      if (
        fallback.some(
          (reason) =>
            reason.code.startsWith("photo:") ||
            reason.detail?.includes("media guard:")
        )
      ) {
        const outcome =
          result.status === "sent"
            ? "posted without its own media"
            : result.status === "unknown"
              ? "outcome unknown"
              : "not posted";
        const expected =
          result.status === "sent" && !fallback.some(isMediaDefect);
        const alertKey = `${options.id}:${outcome}`;
        if (!expected || shouldAlertOnce(alertKey)) {
          await reportDeliveryFailure(
            env,
            `${options.id} story ${story.id.slice(0, 8)} ${outcome}: ${reasons.join("; ")}`,
            { channel: options.id, kind: "story_media" },
            expected ? "info" : undefined
          );
        }
      }
      if (result.status === "unknown" || result.status === "deferred") {
        return result;
      }
      const delivered = result.status === "sent";
      const note = `fallback ${delivered ? "ok" : "failed"}: ${reasons.join("; ")}`;
      console.warn(
        JSON.stringify({
          event: "telegram_story_fallback",
          story: story.id,
          reasons,
          delivered,
        })
      );
      return {
        ...result,
        error: result.error ? `${result.error} | ${note}` : note,
      };

      async function sendPhotoOrText(): Promise<SendResult> {
        const sendOne = (photo: string) =>
          callTelegram("story", token, "sendPhoto", {
            chat_id: chatId,
            photo,
            caption,
            parse_mode: "HTML",
            reply_markup: replyMarkup,
            link_preview_options: STORY_PHOTO_LINK_PREVIEW,
          });

        async function uploadOne(
          photoUrl: string,
          rejection: string | undefined
        ): Promise<SendResult | null> {
          const rememberHost = () => {
            if (isHostFetchRejection(rejection)) {
              markMediaHostRejected(hostOf(photoUrl));
            }
          };
          const image = await downloadPhoto(photoUrl);
          if (!image.ok) {
            fallback.push({ code: image.reason, host: hostOf(photoUrl) });
            if (image.budgetExhausted) {
              return { status: "deferred", error: image.reason };
            }
            if (!image.unfit) rememberHost();
            return null;
          }
          const sent = await uploadTelegramPhoto(
            token,
            {
              chat_id: chatId,
              caption,
              parse_mode: "HTML",
              reply_markup: replyMarkup,
            },
            image
          );
          if (sent.ok) {
            return {
              status: "sent",
              messageId: telegramMessageId(sent.result),
            };
          }
          if (sent.ambiguous || sent.budgetExhausted) return sendFailure(sent);
          fallback.push({
            code: "sendPhoto(upload)",
            detail: sent.description ?? "unknown",
          });
          rememberHost();
          return null;
        }

        async function sendGallery(): Promise<SendResult | null> {
          for (const photoUrl of gallery.slice(0, GALLERY_PHOTO_ATTEMPTS)) {
            const photo = await sendOne(photoUrl);
            if (photo.ok) {
              return {
                status: "sent",
                messageId: telegramMessageId(photo.result),
                post: { kind: "photo", caption },
              };
            }
            if (photo.ambiguous || photo.budgetExhausted) {
              return sendFailure(photo);
            }
            fallback.push({
              code: "sendPhoto",
              host: hostOf(photoUrl),
              detail: photo.description ?? "unknown",
            });
            console.error(
              `telegram sendPhoto failed for ${story.id} ${redactUrlForLog(photoUrl)}: ${photo.description}`
            );
            if (isUrlFetchRejection(photo.description)) {
              const uploaded = await uploadOne(photoUrl, photo.description);
              if (uploaded) return uploaded;
            }
          }
          return null;
        }

        if (gallery.length >= 2) {
          const albumCaption = buildAlbumCaption(story);
          const album = await callTelegram("story", token, "sendMediaGroup", {
            chat_id: chatId,
            media: gallery.map((media, index) =>
              index === 0
                ? {
                    type: "photo",
                    media,
                    caption: albumCaption,
                    parse_mode: "HTML",
                  }
                : { type: "photo", media }
            ),
          });
          if (album.ok) {
            return {
              status: "sent",
              messageId: telegramMessageId(album.result),
              post: { kind: "album", caption: albumCaption },
            };
          }
          if (album.ambiguous || album.budgetExhausted)
            return sendFailure(album);
          fallback.push({
            code: "sendMediaGroup",
            host: [...new Set(gallery.map(hostOf))].join("+"),
            detail: album.description ?? "unknown",
          });
          console.error(
            `telegram sendMediaGroup failed for ${story.id}: ${album.description}; falling back to one photo`
          );
          const sent = await sendGallery();
          if (sent) return sent;
        } else if (gallery.length === 1) {
          const sent = await sendGallery();
          if (sent) return sent;
        }

        fallback.push({
          code:
            gallery.length > 0 ? "photo:none_sent" : "photo:no_usable_image",
        });
        const preview = storyTextLinkPreview(story);
        if (preview.is_disabled) {
          fallback.push({
            code: story.url
              ? "preview:unusable_publisher_url"
              : "preview:no_publisher_url",
          });
        }
        const msg = await callTelegram("story", token, "sendMessage", {
          chat_id: chatId,
          text: caption,
          parse_mode: "HTML",
          reply_markup: replyMarkup,
          link_preview_options: preview,
        });
        if (!msg.ok) return sendFailure(msg);
        return {
          status: "sent",
          messageId: telegramMessageId(msg.result),
          post: { kind: "text", caption },
        };
      }
    },
  };
}

export const telegramNotifier: Notifier = telegramChannel({
  id: "telegram",
  lang: "vi",
  chatId: (env) => telegramChatId(env, "vi").id,
  enabled: (env) => telegramEnabled(env, "vi"),
});

export const telegramEnNotifier: Notifier = telegramChannel({
  id: "telegram-en",
  lang: "en",
  chatId: (env) => telegramChatId(env, "en").id,
  enabled: (env) => telegramEnabled(env, "en"),
});

export function telegramPreviewNotifier(lang: Lang, chatId: string): Notifier {
  return telegramChannel({
    id: `telegram-preview-${lang}`,
    lang,
    chatId: () => chatId,
    enabled: (env) => Boolean(env.TELEGRAM_BOT_TOKEN?.trim() && chatId),
  });
}

interface DayVideoPost {
  date: string;
  lang: Lang;
  youtubeId: string;
  title: string | null;
}

function dayVideoTitle(post: Pick<DayVideoPost, "date" | "lang" | "title">) {
  const title = post.title?.trim();
  if (title) return title;
  return post.lang === "vi"
    ? `Bản tin AI;DR — ${post.date}`
    : `AI;DR Daily Brief — ${post.date}`;
}

function dayVideoWatchUrl(youtubeId: string): string {
  return `https://youtu.be/${youtubeId}`;
}

function dayVideoButtonUrl(youtubeId: string, date: string): string {
  return withUtm(
    dayVideoWatchUrl(youtubeId),
    {
      source: "telegram",
      medium: "social",
      campaign: digestCampaign(date),
      content: `video-${youtubeId}`,
    },
    { external: true }
  );
}

function buildDayVideoCaption(post: DayVideoPost): string {
  return `<b>${escapeHtml(dayVideoTitle(post))}</b>\n\n${escapeHtml(dayVideoWatchUrl(post.youtubeId))}`;
}

export function buildDayVideoReplyMarkup(post: DayVideoPost): object {
  return {
    inline_keyboard: [
      [
        {
          text: "▶ YouTube",
          url: dayVideoButtonUrl(post.youtubeId, post.date),
        },
        {
          text:
            post.lang === "en"
              ? "Day page on aidr.today"
              : "Trang ngày trên aidr.today",
          url: digestDayUrl(post),
        },
      ],
    ],
  };
}

export async function sendDayVideoToTelegram(
  env: Env,
  chatId: string,
  post: DayVideoPost
): Promise<SendResult> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token)
    return { status: "rejected", error: "TELEGRAM_BOT_TOKEN is not set" };
  const caption = buildDayVideoCaption(post);
  const reply_markup = buildDayVideoReplyMarkup(post);
  const photo = await callTelegram("day_video", token, "sendPhoto", {
    chat_id: chatId,
    photo: youtubeThumbnailUrl(post.youtubeId, "maxres"),
    caption,
    parse_mode: "HTML",
    reply_markup,
  });
  if (photo.ok) {
    return { status: "sent", messageId: telegramMessageId(photo.result) };
  }
  if (photo.ambiguous || photo.budgetExhausted) return sendFailure(photo);
  console.error(
    `telegram day video sendPhoto failed: ${photo.description}; sending text`
  );
  const text = await callTelegram("day_video", token, "sendMessage", {
    chat_id: chatId,
    text: caption,
    parse_mode: "HTML",
    reply_markup,
    link_preview_options: {
      url: dayVideoWatchUrl(post.youtubeId),
      prefer_large_media: true,
    },
  });
  if (!text.ok) return sendFailure(text);
  return { status: "sent", messageId: telegramMessageId(text.result) };
}
