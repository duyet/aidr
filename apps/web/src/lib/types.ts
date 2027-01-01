import type { MediaManifest } from "../../worker/media.js";
import type { DayVideo } from "./day-video";
import type { RelatedStory, StoryExplainPair } from "./explain";

export type Lang = "en" | "vi";

export interface ItemSource {
  kind: string;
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

interface FeedItemBase {
  id: string;
  url: string;
  title: string;
  title_vi: string | null;
  category: string | null;
  published_at: number;
  points: number;
  comments: number;
  rank_score: number;
  source_id: string;
  /** Hacker News comment page, when this story was taken from there. */
  hn_url?: string | null;
  source_lang: Lang;
  tags: string[];
  llm_tokens: number;
  image_url: string | null;
  views?: number;
  /** Blog or post the picture belongs to. Never a CDN host. */
  image_credit?: string | null;
  media_manifest?: MediaManifest;
  content_log?: ContentLogEntry[];
  explain?: StoryExplainPair;
  related?: RelatedStory[];
  summary_very_short?: string | null;
  summary_very_short_vi?: string | null;
  summary_medium?: string | null;
  summary_medium_vi?: string | null;
  summary_lengths_v?: number | null;
  vote_net?: number;
  /** All-time opens on the website, in the extension and in the app. Absent when 0. */
  views?: number;
  og_card_urls?: Partial<Record<Lang, string>>;
}

export interface FullFeedItem extends FeedItemBase {
  summary: string | null;
  summary_vi: string | null;
  sources: ItemSource[];
  lazyDetail?: undefined;
}

/** A row with its detail dropped; `lazyDetail` says the full row has some to fetch. */
export interface CollapsedFeedItem extends FeedItemBase {
  summary: null;
  summary_vi: null;
  sources: [];
  lazyDetail: boolean;
}

export type FeedItem = FullFeedItem | CollapsedFeedItem;

/** What a brief row needs from its story. A story of an earlier day has no more. */
export type BriefItem = Pick<
  FeedItem,
  "id" | "category" | "tags" | "image_url"
> &
  Partial<
    Pick<
      FeedItem,
      | "title"
      | "title_vi"
      | "source_lang"
      | "url"
      | "hn_url"
      | "published_at"
      | "views"
    >
  >;

export interface TldrBullet {
  text: string;
  item_ids?: string[];
  image_url?: string | null;
  image_item_id?: string;
}

export interface DayGroup {
  rankedIds?: string[];
  date: string;
  items: FeedItem[];
  categoryCounts: Record<string, number>;
  totalItems?: number;
  /** Every story published that day: the count Calendar and the day page show.
   *  `items` can hold fewer, since the feed caps one source's share. */
  published?: number;
  videos?: Record<Lang, DayVideo | null>;
}

export interface FeedResponse {
  lang?: Lang;
  available_langs?: readonly ["en", "vi"];
  tldr: {
    date: string;
    bullets_en: TldrBullet[];
    bullets_vi: TldrBullet[];
  } | null;
  days: DayGroup[];
  categories: { name: string; count: number }[];
  trending: { tag: string; count: number }[];
  trending_posts?: import("./trending-posts").TrendingPost[];
  learnedKeywords?: string[];
  totalStories: number;
  updatedAt: number;
  lastFetchedAt: number | null;
  hasMore: boolean;
  tldrItems?: BriefItem[];
}
