import { dayArchivePath } from "../../src/lib/day-archive.js";
import { withLang } from "../../src/lib/locale-url.js";
import { SITE_URL } from "../../src/lib/site.js";
import { storyPath } from "../../src/lib/slug.js";
import type { Lang } from "../../src/lib/types.js";
import { splitSentences } from "../sentences.js";
import type { Env } from "../types.js";
import {
  digestCampaign,
  postContent,
  STORY_CAMPAIGN,
  withUtm,
} from "../utm.js";
import {
  type DailyDigest,
  isSubrequestLimitError,
  type Notifier,
  type SendResult,
  type StoryPayload,
} from "./types.js";

/**
 * The Facebook Page named by FACEBOOK_PAGE_ID. No Page is built in.
 *
 * Official Graph only: one link post to `/{page-id}/feed`. Facebook builds
 * the preview from our own page, so the Worker never uploads a photo,
 * a video, or a publisher image. No comments, no Messenger, no likes.
 *
 * The dispatcher already caps this channel the same way as the other
 * English channel: one digest per local day, and the same trending bar,
 * cap, and gap. The message is the full edition text or the full story
 * summary, in paragraphs, plus one link on this install's public origin.
 * Engagement-bait lines are refused before the request.
 *
 * A policy or auth error (and any answer we cannot trust) is recorded as
 * `ambiguous`, which the dispatcher does not retry. Repeating those calls
 * is how a Page gets restricted. A rate-limit answer is a normal failure:
 * the next hourly run tries once.
 */

const DEFAULT_GRAPH_VERSION = "v26.0";
export const GRAPH_ORIGIN = "https://graph.facebook.com";
/** Graph rejects a feed `message` past this. A normal post never reaches it. */
const MESSAGE_CAP = 63_206;

/** Meta asked us to stop. Another call in the same hour makes a ban likelier. */
const TERMINAL_CODES = new Set([10, 100, 190, 200, 368]);
/** Try again on the next hourly run, not in a loop. */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 80001, 80006]);

const ENGAGEMENT_BAIT =
  /\b(like and share|tag a friend|comment (yes|below)|share if you agree)\b/i;

export function facebookConfigured(env: Env): {
  pageId: string;
  token: string;
} {
  const pageId = env.FACEBOOK_PAGE_ID?.trim() ?? "";
  const token = env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim() ?? "";
  if (pageId && !/^[A-Za-z0-9.]{3,64}$/.test(pageId)) {
    throw new Error("FACEBOOK_PAGE_ID is not a Page id");
  }
  // The Page id is public config. The token is what turns the channel on.
  // A token without an id is a deploy bug and must not post to a guessed Page.
  if (token && !pageId) {
    throw new Error(
      "FACEBOOK_PAGE_ACCESS_TOKEN is set but FACEBOOK_PAGE_ID is missing"
    );
  }
  return { pageId, token };
}

export function facebookEnabled(env: Env): boolean {
  const { pageId, token } = facebookConfigured(env);
  return Boolean(pageId && token);
}

/** Graph version for this install. Unset stays on the current default. */
export function facebookGraphVersion(env: Env): string {
  const raw = env.FACEBOOK_GRAPH_VERSION?.trim() || DEFAULT_GRAPH_VERSION;
  if (!/^v\d+\.\d+$/.test(raw)) {
    throw new Error("FACEBOOK_GRAPH_VERSION is not a Graph version");
  }
  return raw;
}

/** Origin of the day page and story permalinks. One place to retarget a fork. */
export function facebookSiteOrigin(env: Env): string {
  const raw = env.SITE_URL?.trim();
  if (!raw) return SITE_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("SITE_URL is not an absolute URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("SITE_URL is not an absolute URL");
  }
  return parsed.origin;
}

/** Day page or story permalink, attributed to the Page.
 *  `withLang`, not `withSiteLang`: the latter only rewrites aidr.today, and
 *  the default language is Vietnamese. A fork origin would otherwise post
 *  the English digest onto the Vietnamese day page. */
export function facebookLink(
  url: string,
  lang: Lang,
  campaign: string,
  content = "post"
): string {
  return withUtm(
    withLang(url, lang),
    { source: "facebook", medium: "social", campaign, content },
    { trustedOrigin: true }
  );
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** One paragraph per sentence. Blank lines already in the source stay
 *  as paragraph breaks, and each block is still split into sentences. */
function asParagraphs(value: string): string[] {
  const blocks = value
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks.flatMap((block) => splitSentences(block.replace(/\s+/g, " ")));
}

/** Join paragraphs. Drop a whole trailing paragraph only if Graph would
 *  reject the message. Never cut a sentence in half. */
function joinParagraphs(paragraphs: string[]): string {
  const kept: string[] = [];
  let length = 0;
  for (const paragraph of paragraphs) {
    const next =
      length === 0 ? paragraph.length : length + 2 + paragraph.length;
    if (next > MESSAGE_CAP) break;
    kept.push(paragraph);
    length = next;
  }
  return kept.join("\n\n");
}

/** Digest body. The link attachment is the day page, so the text stays
 *  the edition itself: one paragraph per sentence, no clipped line. */
export function buildFacebookDigest(
  digest: DailyDigest,
  origin: string = SITE_URL
): {
  message: string;
  link: string;
} {
  const heading =
    digest.lang === "en"
      ? `AI news today — ${digest.date}`
      : `AI hôm nay — ${digest.date}`;
  const paragraphs = [heading];
  for (const bullet of digest.bullets) {
    paragraphs.push(...asParagraphs(bullet.text));
  }
  const link = facebookLink(
    new URL(dayArchivePath(digest.date), origin).toString(),
    digest.lang,
    digestCampaign(digest.date)
  );
  return { message: joinParagraphs(paragraphs), link };
}

/** One trending story. Title, then the full summary as paragraphs.
 *  The link attachment is that story, not the publisher. */
export function buildFacebookStory(
  story: StoryPayload,
  origin: string = SITE_URL
): {
  message: string;
  link: string;
} {
  const paragraphs = [oneLine(story.title)].filter(Boolean);
  if (story.summary) paragraphs.push(...asParagraphs(story.summary));
  const link = facebookLink(
    new URL(storyPath(story, story.lang), origin).toString(),
    story.lang,
    STORY_CAMPAIGN,
    postContent("post", story.id)
  );
  return { message: joinParagraphs(paragraphs), link };
}

function redact(value: string, token: string): string {
  const clipped = value.replace(/\s+/g, " ").trim().slice(0, 180);
  if (!token) return clipped;
  return clipped.split(token).join("[redacted]");
}

interface GraphError {
  message?: string;
  code?: number;
}

function readGraph(raw: string): { id?: string; error?: GraphError } | null {
  try {
    const parsed = JSON.parse(raw) as {
      id?: unknown;
      error?: GraphError;
    } | null;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      id: typeof parsed.id === "string" ? parsed.id : undefined,
      error: parsed.error,
    };
  } catch {
    return null;
  }
}

/** Slack for clock skew and for the post being stamped before the request
 *  that timed out was sent. */
const RECONCILE_WINDOW_MS = 120_000;

/** The Page's recent posts, read once. The id of the one whose text is
 *  `message`, `null` when the read worked and shows none, `undefined` when
 *  the read itself failed (a token with no read permission, a timeout). */
async function findPostedMessage(
  token: string,
  pageId: string,
  message: string,
  version: string,
  since: number
): Promise<string | null | undefined> {
  try {
    const res = await fetch(
      `${GRAPH_ORIGIN}/${version}/${encodeURIComponent(pageId)}/feed?fields=id,message,created_time&limit=10`,
      {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      }
    );
    const parsed = JSON.parse(await res.text()) as {
      data?: { id?: unknown; message?: unknown; created_time?: unknown }[];
      error?: unknown;
    } | null;
    if (!res.ok || parsed?.error || !Array.isArray(parsed?.data)) {
      return undefined;
    }
    const wanted = oneLine(message);
    for (const post of parsed.data) {
      const created = Date.parse(String(post.created_time ?? ""));
      if (
        typeof post.id === "string" &&
        typeof post.message === "string" &&
        oneLine(post.message) === wanted &&
        created >= since - RECONCILE_WINDOW_MS
      ) {
        return post.id;
      }
    }
    return null;
  } catch {
    return undefined;
  }
}

/**
 * The POST got no answer, so the post may be on the Page. Read the Page feed
 * (idempotent, never a second POST) and report it as sent when it is there.
 * Otherwise the outcome stays unknown and is never retried: `quiet`, because
 * a timeout with the post missing from the feed (or a token that cannot read
 * it) is an expected, recorded outcome, not a bug to alert on.
 */
async function reconcileUnanswered(
  token: string,
  pageId: string,
  message: string,
  version: string,
  startedAt: number,
  reason: string
): Promise<SendResult> {
  const found = await findPostedMessage(
    token,
    pageId,
    message,
    version,
    startedAt
  );
  if (found) return { ok: true, messageId: found };
  return {
    ok: false,
    ambiguous: true,
    quiet: true,
    error:
      found === null
        ? `${reason} (not in the Page feed yet)`
        : `${reason} (feed not readable)`,
  };
}

async function publishLink(
  token: string,
  pageId: string,
  message: string,
  link: string,
  version: string
): Promise<SendResult> {
  if (ENGAGEMENT_BAIT.test(message)) {
    return {
      ok: false,
      ambiguous: true,
      error: "refused: engagement bait",
    };
  }
  let status = 0;
  let raw = "";
  const startedAt = Date.now();
  try {
    const res = await fetch(
      `${GRAPH_ORIGIN}/${version}/${encodeURIComponent(pageId)}/feed`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ message, link }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    status = res.status;
    raw = await res.text();
  } catch (error) {
    if (isSubrequestLimitError(error)) {
      return {
        ok: false,
        budgetExhausted: true,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    const reason = `no answer from Facebook: ${error instanceof Error ? error.message : String(error)}`;
    return reconcileUnanswered(
      token,
      pageId,
      message,
      version,
      startedAt,
      reason
    );
  }

  const graph = readGraph(raw);
  if (graph?.id && !graph.error) return { ok: true, messageId: graph.id };

  const code = graph?.error?.code;
  const detail = redact(graph?.error?.message ?? raw, token);
  const error = `Facebook ${code ?? status}: ${detail}`;
  // No JSON, or a 5xx: the post may already be on the Page.
  if (!graph || status >= 500) return { ok: false, ambiguous: true, error };
  if (code !== undefined && TERMINAL_CODES.has(code)) {
    return { ok: false, ambiguous: true, error };
  }
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) {
    return { ok: false, error };
  }
  return { ok: false, error };
}

export const facebookEnNotifier: Notifier = {
  id: "facebook-en",
  lang: "en",
  target: (env) => facebookConfigured(env).pageId,
  enabled: facebookEnabled,

  async sendDigest(env, digest): Promise<SendResult> {
    const { pageId, token } = facebookConfigured(env);
    const post = buildFacebookDigest(digest, facebookSiteOrigin(env));
    return publishLink(
      token,
      pageId,
      post.message,
      post.link,
      facebookGraphVersion(env)
    );
  },

  async sendStory(env, story): Promise<SendResult> {
    const { pageId, token } = facebookConfigured(env);
    const post = buildFacebookStory(story, facebookSiteOrigin(env));
    return publishLink(
      token,
      pageId,
      post.message,
      post.link,
      facebookGraphVersion(env)
    );
  },
};
