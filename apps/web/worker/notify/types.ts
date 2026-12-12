import type { Lang } from "../../src/lib/types.js";
import type { MediaManifest } from "../media.js";
import type { TranslationText } from "../translation-review.js";
import type { Env } from "../types.js";

export interface StoryPayload {
  id: string;
  url: string;
  title: string;
  summary: string | null;
  caption_summary?: string | null;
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
  lead?: string;
  url: string | null;
  emoji?: string;
  category?: string | null;
}

export interface DailyDigest {
  lang: Lang;
  date: string;
  bullets: DigestBullet[];
  citedItemIds?: string[];
}

export type SendResult =
  | { status: "sent"; messageId: string; post?: StoryPost; error?: string }
  | { status: "rejected"; error: string }
  | { status: "unknown"; error: string; quiet?: true }
  | { status: "deferred"; error: string }
  | { status: "withheld"; error: string };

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
  lang: Lang;
  target(env: Env): string;
  enabled(env: Env): boolean;
  sendDigest(env: Env, digest: DailyDigest): Promise<SendResult>;
  postsDigestHighlight?: boolean;
  sendStory(env: Env, story: StoryPayload): Promise<SendResult>;
}

export const TRENDING_BURST_MIN_IMPORTANCE = 9;
