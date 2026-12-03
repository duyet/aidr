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

/**
 * Telegram channel adapter.
 *
 * - Daily digest: ONE text message (`sendMessage`, 4096 chars) naming the six
 *   stories on the day card, each with its summary clause when the six fit.
 *   The card itself is the link preview, large and above the text. There is
 *   no second message for the stories that did not make the card. The
 *   rolling TL;DR is not the digest: it still leads with yesterday after
 *   midnight.
 *   Buttons: the day page, and "▶ YouTube" once the day video exists; the
 *   video usually comes later, so setting it edits the sent digest's
 *   buttons (`editDigestReplyMarkup`).
 * - Digest highlight: right after the digest, the top story on the card goes
 *   out once through `sendStory` (`postsDigestHighlight`; the dispatcher
 *   loads the story and records the send).
 * - Trending story: the generated branded card, plus any other story images
 *   Telegram will take in one album (`sendMediaGroup`, 2–10). One image stays
 *   `sendPhoto` so the Read / AI;DR buttons remain. Text is the fallback.
 *
 * All links carry utm_source=telegram so clicks are measurable in
 * analytics (Telegram's Bot API exposes no read receipts).
 */

/** Telegram message hard limit is 4096 chars after entity parsing; keep
 *  headroom. */
const MESSAGE_CAP = 4000;
/** Stories in the daily digest: the day card's 3×2 grid. */
export const DIGEST_STORIES = 6;
/** Telegram caption hard limit is 1024 chars (TELEGRAM_IV_LIMITS.captionChars);
 *  the title and meta line are part of the same caption, so the summary cap
 *  is computed from whatever is left rather than fixed at 500. */
const CAPTION_SUMMARY_CAP = 500;

/** Bot API `LinkPreviewOptions`; see https://core.telegram.org/bots/api#linkpreviewoptions */
export interface LinkPreviewOptions {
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

/**
 * The digest's preview, large and above the text: the versioned day card PNG
 * (`digestCardUrl`). The Bot API takes any URL here ("If empty, then the first
 * URL found in the message text will be used"), so it need not be in the text,
 * and a bullet link can never take its place. Pointing at the image, not the
 * day page, keeps Telegram's cached page preview (yesterday's card) out, and a
 * new `v` per grid is a new URL. Without a `version` (the day has no card
 * stories, so the card would 404) the preview is the day page.
 */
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
/** The og.aidr.today copy of the versioned card, only once the ingest step has
 *  stored it; otherwise undefined and the Worker URL stays the preview. */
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

/** A fallback reason that points at our data or code, not at a host Telegram
 *  cannot fetch: a publisher URL that cannot be previewed, a video plan that
 *  threw. */
function isMediaDefect(reason: string): boolean {
  return (
    reason.startsWith("preview:") || reason.startsWith("video:plan_failed")
  );
}

/** A story with no usable image goes out as text whose preview is the
 *  publisher page: Telegram fetches that page's own og:image. A publisher URL
 *  the guard refuses turns the preview off rather than losing the post; the
 *  aidr permalink is no substitute, since its og:image is the share card. */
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

/** `utm_content` for a Telegram link: the day or story button, a text link
 *  (digest bullet, album caption), or the link-preview fallback. */
export type TelegramSlot = "button" | "link" | "preview";

/** Locale first, then UTM, so `lang` is never replaced. Third-party URLs and
 *  URLs that already carry utm params come back unchanged. */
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

/** Day card image for the digest date, e.g. `/api/og/date/2026-10-03.png?lang=vi`.
 *  `version` is the tile-id token. Telegram caches an image by URL, so a
 *  new grid needs a new URL. */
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

/** Smallest a headline may be squeezed to before the tail would be dropped. */
const MIN_HIGHLIGHT_CHARS = 32;

/** Fit every story into `cap` visible characters; lines that fit stay whole.
 *  Cut in this order, so no line ends mid-sentence:
 *  (1) drop whole summary clauses, longest first, keeping the headline;
 *  (2) only if the headlines alone still overflow, shorten the longest
 *  headlines at a word boundary. */
export function fitHighlightDigest(
  digest: DailyDigest,
  cap = MESSAGE_CAP
): DailyDigest {
  if (digest.bullets.length === 0) return digest;
  // Per story, what `buildDigestMessage` adds around the text: the blank
  // line, the mark and its space, and " →" when the line links.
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
    // Lowest ceiling every line can share; lines under it are untouched.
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

/** Fallback mark per category when the TL;DR model gave no emoji
 *  (older snapshots, title-fallback digests). */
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

/** Header + linked story lines. Telegram counts the 4096 limit on visible
 *  text (after entity parsing), so hrefs and tags do not count; a line that
 *  would pass `visibleCap` is dropped with everything after it. */
export function buildDigestMessage(
  digest: DailyDigest,
  visibleCap = MESSAGE_CAP
): string {
  const label = digestHeadline(digest);
  // Plain bold: the button and the card already open the day page.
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

/** The site button, then "▶ YouTube" on its own row when the day has a
 *  video in this language (`youtubeId`). */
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

/**
 * Sets the sent digest's buttons for the day video as it is now (`youtubeId`,
 * or none): the video is usually uploaded after the 08:00 digest. Telegram's
 * "message is not modified" means the buttons already match, so it is a
 * success.
 */
export async function editDigestReplyMarkup(
  env: Env,
  chatId: string,
  messageId: string,
  digest: Pick<DailyDigest, "date" | "lang">,
  youtubeId: string | null
): Promise<SendResult> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set" };
  const res = await callTelegram("digest", token, "editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: Number(messageId),
    reply_markup: buildDigestReplyMarkup(digest, youtubeId),
  });
  if (res.ok || /message is not modified/i.test(res.description ?? "")) {
    return { ok: true, messageId };
  }
  return sendFailure(res);
}

/** A story post's text as `sendStory` sends it: the story with its caption
 *  summary, the caption and the Read button. */
export interface PreparedStoryPost {
  story: StoryPayload;
  caption: string;
  replyMarkup: object;
}

/**
 * Builds the post for `payload`, or says why it is withheld: a Vietnamese
 * summary that reads as source copy (a teaser, a byline, "chúng tôi") and
 * has no clean rewrite is not posted raw.
 */
export async function prepareStoryPost(
  env: Env,
  payload: StoryPayload
): Promise<PreparedStoryPost | { withheld: string }> {
  // The album caption has the least room (it carries the Read link), so
  // one summary written to that budget fits the photo and text posts too.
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

/** The caption a post of `kind` carries: an album has no buttons, so its
 *  Read link is in the caption. */
export function storyPostCaption(
  kind: StoryPostKind,
  post: PreparedStoryPost
): string {
  return kind === "album" ? buildAlbumCaption(post.story) : post.caption;
}

/**
 * Rewrites a sent story post's caption in place with the call its kind
 * needs: `editMessageText` for a text post (its preview pinned again, as
 * the send pinned it), `editMessageCaption` otherwise. The Read button is
 * sent again, because an edit without `reply_markup` removes it; an album
 * has none. Telegram's "message is not modified" means the caption already
 * matches, so it is a success.
 */
export async function editStoryCaption(
  env: Env,
  chatId: string,
  messageId: string,
  kind: StoryPostKind,
  post: PreparedStoryPost
): Promise<SendResult> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set" };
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
    return { ok: true, messageId, post: { kind, caption } };
  }
  return sendFailure(res);
}

/** A headline reads as one line or two in the feed. Longer ones were wire
 *  headlines with a dek run in, and pushed the summary out of the caption. */
const CAPTION_TITLE_CAP = 140;
const GALLERY_PHOTO_ATTEMPTS = 3;

/** The caption title without a trailing credit sentence ("From Bloomberg.",
 *  "Theo Reuters."; the meta line names the source): whole, else its leading
 *  clauses, else whole words. A headline with no space to cut at (a pasted
 *  URL) is the one place a hard cut is the only option. */
function captionTitle(title: string): { text: string; cut: boolean } {
  const spaced = title.replace(/\s+/g, " ").trim();
  const clean = stripTrailingAttribution(spaced) || spaced;
  const text =
    fitClauses(clean, CAPTION_TITLE_CAP) ||
    fitWords(clean, CAPTION_TITLE_CAP) ||
    `${clean.slice(0, CAPTION_TITLE_CAP - 1)}…`;
  return { text, cut: text !== clean };
}

/** Characters left for the summary: the 1024 caption cap minus the title,
 *  meta line, separators and `reservedVisible`, never above the readable
 *  `CAPTION_SUMMARY_CAP`. Telegram counts the caption AFTER entity parsing,
 *  so the raw escaped title is an upper bound. */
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

/** Trending story caption: bold title, summary that fits, meta line.
 *  `reservedVisible` keeps a trailing line (the album Read link) inside
 *  the 1024 cap. Telegram counts that line after entity parsing.
 *
 *  The summary is `story.caption_summary` (written to fit by
 *  `captionSummaryFor`) when present, else the channel's own summary cut at a
 *  sentence boundary, else at a word boundary. Leading clauses that only
 *  repeat the title and add no fact are dropped first
 *  (`withoutRestatedHeadline`). A summary that only restates a headline the
 *  caption had to cut stays whole: it is the one place the cut clauses
 *  still show. Raw text is cut first and escaped after, so an entity is
 *  never split. */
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

/** Visible chars of the blank line plus the Read label. The href is not
 *  visible, so it is not reserved against the 1024 caption cap. */
function albumLinkReserve(lang: Lang): number {
  return "\n\n".length + albumReadLabel(lang).length;
}

/** `sendMediaGroup` has no `reply_markup`, so the Read link is one HTML
 *  line under the story caption. */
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

/** Bot API `sendMediaGroup` accepts 2–10 items. One photo uses `sendPhoto`. */
export const TELEGRAM_ALBUM_CAP = 10;

/**
 * Count the images this story actually has. The album attaches as many as
 * Telegram allows; the caption names only the ones that did not fit.
 */
export function storyImageCount(story: StoryPayload): number {
  // Uncapped: this is how many images the story has, not how many the album
  // can carry. The caption needs the difference to say "+N more".
  const gallery = galleryImageUrls(story, Infinity);
  if (gallery.length > 0) return gallery.length;
  return story.image_url ? 1 : 0;
}

/** Images the album could not fit, so the caption can say how many are left
 *  rather than implying the story has no more. */
function extraImageLine(story: StoryPayload): string {
  const { gallery } = resolveStoryMedia(story);
  const extra = Math.max(0, storyImageCount(story) - gallery.length);
  if (extra < 1) return "";
  return story.lang === "en" ? `📎 +${extra} more` : `📎 +${extra} ảnh nữa`;
}

/**
 * One button, and it opens the aidr story page.
 *
 * It used to be two: "Read →" to the publisher, "AI;DR" to the aidr permalink.
 * Splitting them sent the reader to the source for the *link*, while the *image*
 * above it was already the first-party generated card — so the post advertised
 * one story and the button opened another. Pointing "Read →" at the aidr
 * permalink makes the button, the card, and the link preview all agree on one
 * canonical, locale-stable URL, and gives the reader the ranked summary before
 * the publisher's page.
 *
 * Not a `t.me/iv` wrapper. Instant View needs a template approved in the
 * Telegram IV Editor and an editor-generated `rhash`, which only exists inside
 * the operator's editor session. See docs/decisions/telegram-instant-view.md —
 * an `rhash` is never fabricated or guessed here. Until a template is approved,
 * the direct source link is the documented fallback: Telegram builds a plain
 * link preview from the page's own Open Graph tags, which aidr serves.
 */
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

/**
 * The media a trending post can send: the story's own imagery, manifest
 * images and video posters, with the normalized thumbnail as the single-image
 * case. A story with none goes out as text with the publisher preview. The
 * generated share card is not in this set; see `telegram-media-guard.ts`.
 */
export interface StoryMedia {
  /** Story imagery Telegram can take, de-duplicated, at most
   *  `TELEGRAM_ALBUM_CAP`. */
  gallery: string[];
  /** Guard reasons for the images left out (a GIF, the share card). */
  dropped: string[];
}

/** Photo path: a video contributes only its poster (`sendVideo` runs first
 *  when a video passes preflight). `cap` bounds the album; pass `Infinity` to count what the story actually
 *  has, which is what the caption's "+N more" line needs. */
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
  // A lone legacy `image_url` only counts when the manifest has nothing, so a
  // story with a gallery does not repeat its own cover twice.
  if (urls.length === 0) {
    push(primaryThumbnailUrl(story.media_manifest, story.image_url, story.url));
  }
  return urls;
}

/** Host only, for failure reasons: enough to see whether one host is behind
 *  repeated rejections, with no path or query. */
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
    // Sources still publish plain-http images; Telegram takes https only, and
    // most such hosts serve the same file over https.
    const url = found.replace(/^http:/i, "https:");
    const verdict = imageVerdict("story", url);
    if (!verdict.ok) media.dropped.push(`${verdict.reason}@${hostOf(url)}`);
    else if (isMediaHostRejected(hostOf(url))) {
      media.dropped.push(`image:host_rejected@${hostOf(url)}`);
    } else if (media.gallery.length < TELEGRAM_ALBUM_CAP)
      media.gallery.push(url);
  }
  return media;
}

/** Every media URL for the post. Kept for callers that only need the
 *  primary image. */
export function storyPhotoUrls(story: StoryPayload): string[] {
  return resolveStoryMedia(story).gallery;
}

export function storyPhotoUrl(story: StoryPayload): string | null {
  return storyPhotoUrls(story)[0] ?? null;
}

/**
 * Send the story's video (or a mixed album) when the preflight proved it.
 * Returns null on a skip or when Telegram rejects the call, so the caller
 * falls back to the photo path, then text: a rejected call posts nothing. An
 * ambiguous call may have posted, so it is returned and ends the send; so
 * does a call the runtime refused for lack of subrequests.
 */
async function sendVideoStory(
  token: string,
  chatId: string,
  story: StoryPayload,
  caption: string,
  replyMarkup: object,
  fallback: string[] = []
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
    fallback.push(`video:plan_failed:${message}`);
    console.error(`telegram video plan failed for ${story.id}: ${message}`);
    return null;
  }
  if (!plan) {
    fallback.push(...(skips.length > 0 ? skips : ["video:none_sendable"]));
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
    fallback.push(`video:host_rejected@${knownBad}`);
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
        ok: true,
        messageId: telegramMessageId(res.result),
        post: { kind: "video", caption },
      };
    }
    if (res.ambiguous || res.budgetExhausted) return sendFailure(res);
    if (isHostFetchRejection(res.description)) {
      markMediaHostRejected(hostOf(plan.video.url));
    }
    fallback.push(
      `sendVideo@${hostOf(plan.video.url)}:${res.description ?? "unknown"}`
    );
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
    // Hosts in album order, ahead of Telegram's description: the reason is
    // cut at the alert's length limit, and the host is what tells a fetch
    // refusal by one CDN from a bad file (#1143).
    const hosts = plan.items.map((item) =>
      hostOf(item.type === "video" ? item.video.url : item.url)
    );
    if (isHostFetchRejection(res.description)) {
      for (const host of hosts) markMediaHostRejected(host);
    }
    fallback.push(
      `sendMediaGroup(video)@${hosts.join(",")}:${res.description ?? "unknown"}`
    );
    console.error(
      `telegram video sendMediaGroup failed for ${story.id}: ${res.description}; falling back`
    );
    return null;
  }
  return {
    ok: true,
    messageId: telegramMessageId(res.result),
    post: { kind: "album", caption: albumCaption },
  };
}

/** `sendMessage` answers once Telegram stores the text. */
export const TELEGRAM_TEXT_TIMEOUT_MS = 15_000;
/**
 * Media sent by URL is downloaded by Telegram before it answers. The digest
 * card is rendered on demand at its URL (`/api/og/date/…png`, a new `v` per
 * edition, so cold on first fetch): tile photos in batches of 6, up to 5s per
 * batch, until the grid fills, then the PNG render. That can pass 15s, and an abort
 * then is an unknown outcome (AIDR-8/9), so media calls wait longer. The
 * digest is a `sendMessage` whose preview is that card, so it waits as long.
 */
export const TELEGRAM_MEDIA_TIMEOUT_MS = 45_000;

const MEDIA_METHODS = new Set(["sendPhoto", "sendMediaGroup", "sendVideo"]);

export function telegramTimeoutMs(method: string): number {
  return MEDIA_METHODS.has(method)
    ? TELEGRAM_MEDIA_TIMEOUT_MS
    : TELEGRAM_TEXT_TIMEOUT_MS;
}

interface TelegramResponse {
  ok: boolean;
  /** No usable answer from Telegram, so the message may or may not be posted. */
  ambiguous?: boolean;
  /** The Worker refused the request (subrequest budget); nothing was sent. */
  budgetExhausted?: boolean;
  /** Telegram's own code on a definite rejection; 429 is its rate limit. */
  error_code?: number;
  /** `sendMessage`/`sendPhoto` return one message; `sendMediaGroup` returns an array. */
  result?: { message_id?: number } | Array<{ message_id?: number }>;
  description?: string;
}

function telegramMessageId(result: TelegramResponse["result"]): string {
  const message = Array.isArray(result) ? result[0] : result;
  return String(message?.message_id ?? "");
}

function sendFailure(res: TelegramResponse): SendResult {
  return {
    ok: false,
    error: res.description ?? "unknown",
    ...(res.ambiguous ? { ambiguous: true } : {}),
    ...(res.budgetExhausted ? { budgetExhausted: true } : {}),
  };
}

/**
 * Never throws. Only a JSON answer from Telegram is a definite outcome:
 * `ok: true` posted, `ok: false` posted nothing. Everything else is
 * `ambiguous`: Telegram fetches media URLs itself, so a timeout or a dropped
 * connection can come after it accepted the message, and a non-JSON body is a
 * proxy error page (the Bot API always answers in JSON) that says nothing
 * about what Telegram did. Callers must not send again after an ambiguous
 * result.
 */
async function callTelegram(
  kind: TelegramPostKind,
  token: string,
  method: string,
  body: Record<string, unknown>,
  timeoutMs = telegramTimeoutMs(method)
): Promise<TelegramResponse> {
  // Checked before the network: a rejection posts nothing and answers like a
  // definite `ok: false`, so the sender's fallback chain records the reason.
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

/** One `sendPhoto` carrying the image bytes, for a photo Telegram could not
 *  fetch by URL. Same outcome rules as `callTelegram`. */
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
    // Out of subrequests: the runtime refused before anything was sent, so
    // this is a clean retry, not an unknown outcome.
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
    // A 429 posted nothing and ends the fallback chain, the same as an empty
    // subrequest budget: the row stays retryable and no attempt is spent.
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

/** Chat id for a language channel. Vietnamese still accepts the old
 *  `TELEGRAM_CHAT_ID` until `.env.local` is migrated. */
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
      // One message: the day card's stories under the card as its preview.
      // The edition is the fallback when the day has no published stories.
      const page = await digestPage(env, digest);
      const shown = {
        ...page.digest,
        bullets: page.digest.bullets.slice(0, DIGEST_STORIES),
      };
      // Media timeout: Telegram may fetch the cold card for the preview
      // before it answers, and an abort is an unknown outcome.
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
      return { ok: true, messageId: telegramMessageId(res.result) };
    },

    async sendStory(env: Env, payload: StoryPayload): Promise<SendResult> {
      const token = env.TELEGRAM_BOT_TOKEN as string;
      const chatId = options.chatId(env);
      const prepared = await prepareStoryPost(env, payload);
      if ("withheld" in prepared) {
        return { ok: false, withheld: true, error: prepared.withheld };
      }
      const { story, caption, replyMarkup } = prepared;
      const { gallery, dropped } = resolveStoryMedia(story);

      const fallback = dropped.map((reason) => `gallery:${reason}`);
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
      // A story without its own picture, or one a guard rule refused, is a
      // defect to look at (a bad manifest, a host Telegram cannot fetch), not
      // a silent downgrade: it reaches the owner whatever the send's outcome.
      // The one exception is an imageless story that still went out with its
      // publisher preview (a Hugging Face paper whose only image is a
      // generic card): that is #804's intended fallback, so it is info.
      if (
        fallback.some(
          (reason) =>
            reason.startsWith("photo:") || reason.includes("media guard:")
        )
      ) {
        const outcome = result.ok
          ? "posted without its own media"
          : result.ambiguous
            ? "outcome unknown"
            : "not posted";
        // A story that still went out (as text with the publisher preview)
        // only lost its picture to a host Telegram cannot fetch: expected,
        // so info. Not posted, unknown, or a data defect (a missing
        // publisher URL, a failed video plan) stays an error. An expected
        // downgrade alerts once an hour per channel, not once per story.
        const expected = result.ok && !fallback.some(isMediaDefect);
        const alertKey = `${options.id}:${outcome}`;
        if (!expected || shouldAlertOnce(alertKey)) {
          await reportDeliveryFailure(
            env,
            `${options.id} story ${story.id.slice(0, 8)} ${outcome}: ${fallback.join("; ")}`,
            { channel: options.id, kind: "story_media" },
            expected ? "info" : undefined
          );
        }
      }
      // A downgrade (video -> photo -> text) is silent unless the reason lands
      // somewhere: `last_error` keeps it on the sent row, the log on the Worker.
      if (result.ambiguous || result.budgetExhausted) return result;
      const note = `fallback ${result.ok ? "ok" : "failed"}: ${fallback.join("; ")}`;
      console.warn(
        JSON.stringify({
          event: "telegram_story_fallback",
          story: story.id,
          reasons: fallback,
          delivered: result.ok,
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

        // Telegram's fetcher was refused, the Worker may not be: download the
        // image and upload the bytes. Called only after a definite rejection,
        // so the story is not in the channel yet. An upload with no clean
        // answer ends the send like any other ambiguous call.
        async function uploadOne(photoUrl: string): Promise<SendResult | null> {
          const image = await downloadPhoto(photoUrl);
          if (!image.ok) {
            fallback.push(`${image.reason}@${hostOf(photoUrl)}`);
            return image.budgetExhausted
              ? { ok: false, budgetExhausted: true, error: image.reason }
              : null;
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
            return { ok: true, messageId: telegramMessageId(sent.result) };
          }
          if (sent.ambiguous || sent.budgetExhausted) return sendFailure(sent);
          fallback.push(`sendPhoto(upload):${sent.description ?? "unknown"}`);
          return null;
        }

        // One dead or hotlink-hostile lead must not cost the post its real
        // photos: try the first few in order. Returns null when every
        // definite rejection was absorbed; the text post follows.
        async function sendGallery(): Promise<SendResult | null> {
          for (const photoUrl of gallery.slice(0, GALLERY_PHOTO_ATTEMPTS)) {
            const photo = await sendOne(photoUrl);
            if (photo.ok) {
              return {
                ok: true,
                messageId: telegramMessageId(photo.result),
                post: { kind: "photo", caption },
              };
            }
            if (photo.ambiguous || photo.budgetExhausted) {
              return sendFailure(photo);
            }
            fallback.push(
              `sendPhoto:${photo.description ?? "unknown"}@${hostOf(photoUrl)}`
            );
            console.error(
              `telegram sendPhoto failed for ${story.id} ${redactUrlForLog(photoUrl)}: ${photo.description}`
            );
            if (isUrlFetchRejection(photo.description)) {
              const uploaded = await uploadOne(photoUrl);
              if (uploaded) return uploaded;
              // Telegram and the Worker were both refused: skip this host
              // for the next stories instead of asking again.
              if (isHostFetchRejection(photo.description)) {
                markMediaHostRejected(hostOf(photoUrl));
              }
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
              ok: true,
              messageId: telegramMessageId(album.result),
              post: { kind: "album", caption: albumCaption },
            };
          }
          // Each fallback below runs only after a definite rejection. An
          // ambiguous result may already be in the channel, so it ends the send.
          // Out of subrequests, every fallback would be refused too.
          if (album.ambiguous || album.budgetExhausted)
            return sendFailure(album);
          fallback.push(
            `sendMediaGroup:${album.description ?? "unknown"}@${[...new Set(gallery.map(hostOf))].join("+")}`
          );
          console.error(
            `telegram sendMediaGroup failed for ${story.id}: ${album.description}; falling back to one photo`
          );
          const sent = await sendGallery();
          if (sent) return sent;
        } else if (gallery.length === 1) {
          const sent = await sendGallery();
          if (sent) return sent;
        }

        // Text with the publisher page pinned as the preview: a real picture
        // where Telegram can fetch one, never the share card.
        fallback.push(
          gallery.length > 0 ? "photo:none_sent" : "photo:no_usable_image"
        );
        const preview = storyTextLinkPreview(story);
        if (preview.is_disabled) {
          fallback.push(
            story.url
              ? "preview:unusable_publisher_url"
              : "preview:no_publisher_url"
          );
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
          ok: true,
          messageId: telegramMessageId(msg.result),
          post: { kind: "text", caption },
        };
      }
    },
  };
}

/** Vietnamese channel. A second English channel is a new notifier entry,
 *  not a flag on this one. */
export const telegramNotifier: Notifier = telegramChannel({
  id: "telegram",
  lang: "vi",
  chatId: (env) => telegramChatId(env, "vi").id,
  enabled: (env) => telegramEnabled(env, "vi"),
});

/** English channel. Same bot token and the same send path; the chat id
 *  comes from TELEGRAM_EN_CHAT_ID, not a hardcoded username. */
export const telegramEnNotifier: Notifier = telegramChannel({
  id: "telegram-en",
  lang: "en",
  chatId: (env) => telegramChatId(env, "en").id,
  enabled: (env) => telegramEnabled(env, "en"),
});

/** Admin preview: same send path, any chat (the staging channel), so a format
 *  change can be checked before it reaches the real channels. */
export function telegramPreviewNotifier(lang: Lang, chatId: string): Notifier {
  return telegramChannel({
    id: `telegram-preview-${lang}`,
    lang,
    chatId: () => chatId,
    enabled: (env) => Boolean(env.TELEGRAM_BOT_TOKEN?.trim() && chatId),
  });
}

export interface DayVideoPost {
  date: string;
  lang: Lang;
  youtubeId: string;
  /** Stored display title; a default headline is used when empty. */
  title: string | null;
}

/** Same date headline as the digest: "AI;DR Daily Brief — 2026-10-03". */
function dayVideoTitle(post: Pick<DayVideoPost, "date" | "lang" | "title">) {
  const title = post.title?.trim();
  if (title) return title;
  return post.lang === "vi"
    ? `Bản tin AI;DR — ${post.date}`
    : `AI;DR Daily Brief — ${post.date}`;
}

export function dayVideoWatchUrl(youtubeId: string): string {
  return `https://youtu.be/${youtubeId}`;
}

/** The watch link on a button, tagged like the email's video link: the day's
 *  campaign and the video id as the post, so YouTube-side traffic can be told
 *  from the site button. */
export function dayVideoButtonUrl(youtubeId: string, date: string): string {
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

export function buildDayVideoCaption(post: DayVideoPost): string {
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

/**
 * Post a day's YouTube video to Telegram: the video thumbnail as a photo with
 * the title, the watch link and the YouTube / day page buttons. YouTube has no
 * `maxresdefault.jpg` for some uploads, so a definite `sendPhoto` rejection
 * falls back to a text message (the link preview shows the video). An
 * ambiguous outcome is never retried: Telegram may already have posted it.
 */
export async function sendDayVideoToTelegram(
  env: Env,
  chatId: string,
  post: DayVideoPost
): Promise<SendResult> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!token) return { ok: false, error: "TELEGRAM_BOT_TOKEN is not set" };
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
    return { ok: true, messageId: telegramMessageId(photo.result) };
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
  return { ok: true, messageId: telegramMessageId(text.result) };
}
