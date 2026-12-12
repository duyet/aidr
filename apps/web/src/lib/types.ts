import type { MediaManifest } from "../../worker/media.js";
import type { DayVideo } from "./day-video";
import type { RelatedStory, StoryExplainPair } from "./explain";

export type Lang = "en" | "vi";

export interface ItemSource {
  kind: string; // source | support | discussion
  author: string | null;
  posted_at: number | null;
  quote: string | null;
  url: string | null;
}

export interface ContentLogEntry {
  field: "title" | "summary";
  lang: string;
  before_text: string | null;
  after_text: string | null;
  reason: string;
  created_at: number;
}

export interface FeedItem {
  id: string;
  url: string;
  title: string;
  title_vi: string | null;
  summary: string | null;
  summary_vi: string | null;
  category: string | null;
  published_at: number;
  points: number;
  comments: number;
  rank_score: number;
  source_id: string;
  /** Language the source published in; `title` and `summary` are in it. */
  source_lang: Lang;
  tags: string[];
  sources: ItemSource[];
  llm_tokens: number;
  image_url: string | null;
  media_manifest?: MediaManifest;
  /** Recent title/summary edits. Set by getStory. Omitted on feed rows. */
  content_log?: ContentLogEntry[];
  /** Prepared Explain text per language, set by /api/story only while
   *  EXPLAIN_ENABLED is "1" and the story has a `story_explain` row. A
   *  language with no usable text is null. */
  explain?: StoryExplainPair;
  /** "More on this": up to 4 stories from other days, best first. Set by
   *  /api/story ([] when none). */
  related?: RelatedStory[];
  /** Very short summary per language (ALGORITHM.md §9c). Set only while
   *  SUMMARY_LENGTHS_ENABLED is "1": by /api/feed and /api/story. Null when
   *  the story has no usable version in that language. */
  summary_very_short?: string | null;
  summary_very_short_vi?: string | null;
  /** Medium summary per language. Set by /api/story only, never by the feed. */
  summary_medium?: string | null;
  summary_medium_vi?: string | null;
  /** Prompt version the versions were written with, or null when none. */
  summary_lengths_v?: number | null;
  vote_net?: number;
  /** Set only on SSR feed items, which ship without summary/sources to
   * keep the dehydrated payload small. When true the row lazily refetches
   * the full story from /api/story on first expand. Never set by
   * /api/feed or /api/story — their items are always complete. */
  lazyDetail?: boolean;
  /** og.aidr.today share card per language, set only by the story page
   *  loader when the static card is rendered and current. */
  og_card_urls?: Partial<Record<Lang, string>>;
}

export interface TldrBullet {
  text: string;
  item_ids?: string[];
  /** Story og/thumbnail for the first linked item that has one.
   * Additive read-time field — not stored on `tldr_snapshots`. */
  image_url?: string | null;
  /** The story `image_url` belongs to, so the feed thumb can ask
   * `/api/thumb/<id>` for a resized copy. Read-time only, like `image_url`. */
  image_item_id?: string;
}

export interface DayGroup {
  /** Published order of `items`, set when a reader's topics reorder them. */
  rankedIds?: string[];
  date: string; // YYYY-MM-DD
  items: FeedItem[];
  categoryCounts: Record<string, number>;
  /** Set when the homepage SSR payload carries only the first stories of
   * this day: the day's true story count. Absent means `items` is whole. */
  totalItems?: number;
  /** The day's video per language (`day_videos`), null where that language
   * has none; one never stands in for the other. Always set by `getFeed`. */
  videos?: Record<Lang, DayVideo | null>;
}

export interface FeedResponse {
  lang?: Lang;
  /** Public feed/story payloads intentionally retain both translations. */
  available_langs?: readonly ["en", "vi"];
  tldr: {
    date: string;
    bullets_en: TldrBullet[];
    bullets_vi: TldrBullet[];
  } | null;
  days: DayGroup[];
  categories: { name: string; count: number }[];
  trending: { tag: string; count: number }[];
  /** Stories the Telegram notifier posted as trending posts in the last 48
   * hours, newest first. Set by /api/feed only. */
  trending_posts?: import("./trending-posts").TrendingPost[];
  learnedKeywords?: string[];
  totalStories: number;
  updatedAt: number;
  /**
   * Epoch seconds from the newest published item's initial `fetched_at`
   * value. This is an item-level timestamp, not workflow completion.
   */
  lastFetchedAt: number | null;
  hasMore: boolean;
  /** Homepage SSR only: digest-linked stories that are not in `days`, so
   * the AI;DR rows keep their topic colour and highlights. */
  tldrItems?: Pick<FeedItem, "id" | "category" | "tags" | "image_url">[];
}
