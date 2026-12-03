import type { Lang } from "../../src/lib/types.js";
import type { MediaManifest } from "../media.js";
import type { TranslationText } from "../translation-review.js";
import type { Env } from "../types.js";

/** A trending story posted individually. Title and summary are already
 *  language-resolved: English uses the source fields; Vietnamese uses the
 *  translation when the title is present, otherwise the source fields. */
export interface StoryPayload {
  id: string;
  url: string;
  title: string;
  summary: string | null;
  /** Telegram only: a rewrite of `summary` that fits the caption budget,
   *  stored in `notify_summaries`. Set at send time, never read from D1 rows
   *  of another language. */
  caption_summary?: string | null;
  /** Vietnamese channel only: the English the translation was made from
   *  (`sentSource`), so a caption rewrite gets the same draft check. */
  translation_source?: TranslationText;
  image_url: string | null;
  media_manifest?: MediaManifest | null;
  category: string | null;
  points: number;
  comments: number;
  rank_score: number;
  llm_importance: number | null;
  lang: Lang;
}

export interface DigestBullet {
  text: string;
  /** The headline alone, when `text` also carries a summary clause. The
   *  caption fitter drops the clause (not part of the headline) first. */
  lead?: string;
  url: string | null;
  emoji?: string;
  category?: string | null;
}

export interface DailyDigest {
  lang: Lang;
  date: string;
  bullets: DigestBullet[];
  /** Every story the snapshot's bullets cite, not only each bullet's first.
   *  Kept for the posted-events record when the day has no card stories. */
  citedItemIds?: string[];
}

/**
 * What a send did. `error` is the text stored as `last_error`: on `sent`
 * it is the note a send carries (the fallbacks it took), on the others why
 * nothing is known to be posted.
 *
 * - `rejected`: the channel refused it and nothing was posted. It costs an
 *   attempt and is retried up to NOTIFY_MAX_ATTEMPTS.
 * - `unknown`: the channel gave no usable answer (timeout, dropped
 *   connection, proxy error page), or refused in a way that must not be
 *   retried, so the message may be posted. It is never sent again. `quiet`
 *   marks an unknown outcome that was expected and already checked (a
 *   Facebook timeout whose Page feed read found no post): it is reported at
 *   info level, not as a bug.
 * - `deferred`: nothing was posted and a later run may send again at no
 *   cost in attempts: the Workflow instance spent its subrequest budget, or
 *   Telegram answered 429.
 * - `withheld`: the copy failed a check that only runs at send time (a
 *   Vietnamese summary that reads as source copy and has no clean rewrite).
 *   Nothing left the isolate, so there is no owner alert and trending tries
 *   its next story. The attempt still counts, so a story is withheld at most
 *   NOTIFY_MAX_ATTEMPTS times.
 */
export type SendResult =
  | { status: "sent"; messageId: string; post?: StoryPost; error?: string }
  | { status: "rejected"; error: string }
  | { status: "unknown"; error: string; quiet?: true }
  | { status: "deferred"; error: string }
  | { status: "withheld"; error: string };

/** How a story post was sent. `photo` and `video` carry the caption and the
 *  Read button, `album` carries the Read link in its caption, `text` is a
 *  `sendMessage`. Each needs its own edit call. */
export type StoryPostKind = "photo" | "video" | "album" | "text";

interface StoryPost {
  kind: StoryPostKind;
  caption: string;
}

export function isSubrequestLimitError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /too many subrequests/i.test(message);
}

export interface Notifier {
  id: string;
  /**
   * The only language this channel carries. A locale is its own notifier
   * (`telegram` is `vi`, `telegram-en` is `en`), not a flag. The dispatcher
   * never substitutes the other language: a story or digest column in this
   * language is required, or the channel skips.
   */
  lang: Lang;
  target(env: Env): string;
  /** False when the channel is fully unset (local/dev). Throws when
   *  half-configured (e.g. chat id without token) so a deploy bug
   *  cannot silently skip sends. */
  enabled(env: Env): boolean;
  sendDigest(env: Env, digest: DailyDigest): Promise<SendResult>;
  postsDigestHighlight?: boolean;
  sendStory(env: Env, story: StoryPayload): Promise<SendResult>;
}

/** Big-news days (a launch event, a run of major stories): a story at this
 *  importance may go past the normal cap and gap, up to the burst limits.
 *  The day's own scores open the extra room, no event list is kept. Webhooks
 *  also mark these stories "warning". */
export const TRENDING_BURST_MIN_IMPORTANCE = 9;
