/**
 * Every analytics event the product can send. Each row names who sends it,
 * its params and the product question it answers. `track()`, the GA4
 * custom-dimension list and docs/analytics-events.md all derive from this
 * object. To add an event, add a row with its question; if you cannot write
 * the question, do not add the event.
 */
import { THEME_IDS } from "@aidr/ui/themes";
import type { Metric } from "web-vitals";
import type {
  Accent,
  BilingualFirst,
  FeedDays,
  Highlight,
  Layout,
  NewsCols,
  ReaderBg,
  ReaderDensity,
  ReaderFont,
  TldrCols,
  TldrCount,
  TldrView,
} from "../prefs";
import {
  count,
  dim,
  itemId,
  label,
  num,
  oneOf,
  opt,
  type ParamsOf,
  path,
  type Spec,
  slug,
} from "./schema";

export type Sender = "browser" | "worker" | "extension" | "ios";
export type Sink = "ga4" | "posthog";
export const SINKS = ["ga4", "posthog"] as const satisfies readonly Sink[];

export interface EventSpec {
  sender: Sender;
  question: string;
  params: Record<string, Spec>;
  sinks?: readonly Sink[];
}

export const CHANNELS = [
  "extension",
  "telegram",
  "email",
  "facebook",
  "youtube",
  "rss",
  "share",
  "other",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const PAGE_TYPES = [
  "home",
  "story",
  "day",
  "week",
  "calendar",
  "data",
  "subscribe",
  "about",
  "other",
] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/**
 * Every internal route or external link id `nav_click.to` may carry. A fixed
 * list, so a typo or a href with a query string fails type-check.
 */
export const NAV_TARGETS = [
  "/",
  "/weeks",
  "/calendar",
  "/models",
  "/papers",
  "/about",
  "/brand",
  "/mcp",
  "/data",
  "/data/algo",
  "/data/runs",
  "/contribute",
  "/release",
  "/changelog",
  "/privacy",
  "/terms",
  "/sign-in",
  "/ios",
  "app_store",
  "testflight",
  "extension",
  "telegram",
  "github",
  "duyet.net",
  "anyrouter.dev",
] as const;
export type NavTarget = (typeof NAV_TARGETS)[number];

const LANGS = ["vi", "en"] as const;
/** `copy` or a reader id from `RSS_READERS` in lib/rss-subscribe.ts. */
export const RSS_SUBSCRIBE_TARGETS = [
  "copy",
  "feedly",
  "inoreader",
  "newsblur",
  "feed",
] as const;
export type RssSubscribeTarget = (typeof RSS_SUBSCRIBE_TARGETS)[number];
/** `id` of each client in `MCP_CLIENTS` in lib/mcp-install.ts. */
export const MCP_INSTALL_TARGETS = [
  "cursor",
  "vscode",
  "vscode-insiders",
  "lmstudio",
  "claude-ai",
  "claude-code",
] as const;
export type McpInstallTarget = (typeof MCP_INSTALL_TARGETS)[number];
const LINK_PLACEMENTS = [
  "header",
  "header_menu",
  "timeline_menu",
  "phone_menu",
  "footer",
  "subscribe_page",
  "tab_bar",
  "story_end",
  "home_rail",
  "ios_page",
  "story_page",
] as const;
/** Mirrors SUBSCRIBE_SOURCES in worker/subscribe/handlers.ts (test-enforced). */
export const SUBSCRIBE_SOURCES = ["news", "extension"] as const;

const ON_OFF = ["on", "off"] as const;
const NO_VALUE = [] as const;
const READER_BGS = [
  "default",
  "cream",
  "gray",
  "dark",
  "black",
] as const satisfies readonly ReaderBg[];
const READER_DENSITIES = [
  "dense",
  "compact",
  "medium",
  "comfortable",
  "relaxed",
  "spacious",
  "airy",
] as const satisfies readonly ReaderDensity[];
const TLDR_COUNTS = [
  "8",
  "12",
  "16",
] as const satisfies readonly `${TldrCount}`[];
const READER_FONTS = ["sans", "serif"] as const satisfies readonly ReaderFont[];
const LAYOUTS = [
  "compact",
  "comfortable",
  "newspaper",
] as const satisfies readonly Layout[];
const ACCENTS = [
  "yellow",
  "blue",
  "green",
  "rose",
  "violet",
] as const satisfies readonly Accent[];
const HIGHLIGHTS = [
  "topic",
  "one",
  "none",
] as const satisfies readonly Highlight[];
const TLDR_COLS = ["1", "2", "3"] as const satisfies readonly `${TldrCols}`[];
const TLDR_VIEWS = [
  "image",
  "rows2",
  "rows3",
] as const satisfies readonly TldrView[];
const NEWS_COLS = ["2", "3"] as const satisfies readonly `${NewsCols}`[];
const FEED_DAYS = ["1", "3", "7"] as const satisfies readonly `${FeedDays}`[];
/** Quick looks in Customize: one event per look, then its prefs apply. */
const LOOKS = ["compact", "newspaper", "night", "bilingual"] as const;

/**
 * Each reader setting and the values `prefs_change` may report for it. An
 * empty list means the setting has no enum value to report (fontSize is a
 * continuous scale, reset has none).
 */
export const PREF_VALUES = {
  bg: READER_BGS,
  theme: ["auto", "light", "dark"],
  font: READER_FONTS,
  fontSize: NO_VALUE,
  density: READER_DENSITIES,
  reset: NO_VALUE,
  tldrCount: TLDR_COUNTS,
  bilingualDialog: ON_OFF,
  "sections.trending": ON_OFF,
  "sections.tldr": ON_OFF,
  "sections.days": ON_OFF,
  "sections.categories": ON_OFF,
  layout: LAYOUTS,
  accent: ACCENTS,
  highlight: HIGHLIGHTS,
  headFont: READER_FONTS,
  bilingual: ON_OFF,
  bilingualFirst: LANGS satisfies readonly BilingualFirst[],
  tldrCols: TLDR_COLS,
  tldrView: TLDR_VIEWS,
  newsCols: NEWS_COLS,
  thumbs: ON_OFF,
  votes: ON_OFF,
  sidebar: ON_OFF,
  summaries: ON_OFF,
  feedDays: FEED_DAYS,
  infiniteDays: ON_OFF,
  look: LOOKS,
  skin: THEME_IDS,
} as const satisfies Record<string, readonly string[]>;
type PrefName = keyof typeof PREF_VALUES;
type PrefValue = (typeof PREF_VALUES)[PrefName][number];
const PREF_NAMES = Object.keys(PREF_VALUES) as PrefName[];
const ALL_PREF_VALUES = [
  ...new Set(Object.values(PREF_VALUES).flat()),
] as PrefValue[];

export const EVENTS = {
  page_view: {
    sender: "browser",
    // PostHog captures its own $pageview on load and on history changes
    // (posthog-js `defaults` >= 2025-05-24), so this goes to GA4 only.
    sinks: ["ga4"],
    question: "Which pages and page types do readers reach?",
    params: { page_path: path(), page_type: dim(oneOf(PAGE_TYPES)) },
  },
  channel_landing: {
    sender: "browser",
    question:
      "Which channel, campaign and slot brings readers in, and to which page?",
    params: {
      channel: dim(oneOf(CHANNELS)),
      page_type: dim(oneOf(PAGE_TYPES)),
      page_path: path(),
      utm_medium: opt(slug()),
      utm_campaign: opt(slug()),
      utm_content: opt(slug()),
    },
  },
  nav_click: {
    sender: "browser",
    question:
      "`to` is one of `NAV_TARGETS` (route path like `/weeks`, or a bare name like `github`, never an href or query). Which navigation links get used, from which placement?",
    params: { to: oneOf(NAV_TARGETS), placement: dim(oneOf(LINK_PLACEMENTS)) },
  },
  channel_click: {
    sender: "browser",
    question: "Which follow or install CTA, in which placement, gets clicked?",
    params: {
      channel: dim(oneOf(CHANNELS)),
      placement: dim(oneOf(LINK_PLACEMENTS)),
      lang: opt(dim(oneOf(LANGS))),
    },
  },
  rss_subscribe: {
    sender: "browser",
    question:
      "On the RSS tab, which feed language gets copied or opened, and in which reader?",
    params: {
      target: dim(oneOf(RSS_SUBSCRIBE_TARGETS)),
      lang: dim(oneOf(LANGS)),
    },
  },
  mcp_install: {
    sender: "browser",
    question:
      "Which MCP client do readers add the AI;DR server to, by deeplink or by copying the URL or command?",
    params: { target: dim(oneOf(MCP_INSTALL_TARGETS)) },
  },
  topic_filter: {
    sender: "browser",
    question: "Which topics do readers filter by, and from where?",
    params: {
      tag: label(),
      from: dim(oneOf(["nav", "trending", "search"])),
    },
  },
  search: {
    sender: "browser",
    question: "Do readers run a full search?",
    params: { query_len: count() },
  },
  tldr_toggle: {
    sender: "browser",
    question: "Do readers prefer the image, 2-row or 3-row TL;DR?",
    params: { view: dim(oneOf(["image", "rows2", "rows3"])) },
  },
  calendar_open: {
    sender: "browser",
    question: "Do readers browse past editions?",
    params: { placement: dim(oneOf(["popover", "sheet"])) },
  },
  intro_video_open: {
    sender: "browser",
    question: "Does the intro video get opened?",
    params: { placement: dim(oneOf(["header", "phone_menu"])) },
  },
  story_view: {
    sender: "browser",
    question: "Which stories get opened, how, and on which page?",
    params: {
      item_id: itemId(),
      via: dim(oneOf(["row"])),
      page_type: dim(oneOf(PAGE_TYPES)),
    },
  },
  source_click: {
    sender: "browser",
    question: "Is the summary enough, or do readers go to the source?",
    params: {
      item_id: itemId(),
      placement: dim(oneOf(["row", "dialog", "sources"])),
    },
  },
  media_open: {
    sender: "browser",
    question: "Is story media worth its bytes?",
    params: {
      item_id: opt(itemId()),
      media: dim(oneOf(["thumb", "image", "video"])),
      index: opt(count()),
    },
  },
  prefs_change: {
    sender: "browser",
    question: "Which reader settings get changed, and to what?",
    params: {
      pref: dim(oneOf(PREF_NAMES)),
      pref_value: opt(dim(oneOf(ALL_PREF_VALUES))),
    },
  },
  lang_change: {
    sender: "browser",
    question: "How often do readers switch language, and to which?",
    params: { lang: dim(oneOf(LANGS)) },
  },
  subscribe_submit: {
    sender: "browser",
    question: "Who starts an email signup, from which form?",
    params: { source: dim(oneOf(SUBSCRIBE_SOURCES)) },
  },
  subscribe_success: {
    sender: "browser",
    question: "Which forms turn into a signup request?",
    params: { source: dim(oneOf(SUBSCRIBE_SOURCES)) },
  },
  subscribe_error: {
    sender: "browser",
    question: "Why do signups fail?",
    params: {
      source: dim(oneOf(SUBSCRIBE_SOURCES)),
      reason: dim(oneOf(["invalid", "rate_limited", "network", "server"])),
    },
  },
  web_vitals: {
    sender: "browser",
    question: "Are Core Web Vitals healthy, by edge cache state?",
    params: {
      metric_name: dim(oneOf(["LCP", "CLS", "INP", "FCP", "TTFB"])),
      // GA4 sums `value`; CLS is sent x1000 so it survives rounding.
      value: count(),
      metric_value: num(),
      metric_rating: dim(oneOf(["good", "needs-improvement", "poor"])),
      metric_id: opt(slug()),
      navigation_type: oneOf([
        "navigate",
        "reload",
        "back-forward",
        "back-forward-cache",
        "prerender",
        "restore",
        "soft-navigation",
      ] as const satisfies readonly Metric["navigationType"][]),
      edge_cache: dim(oneOf(["HIT", "STALE", "R2", "MISS", "none"])),
      page_path: path(),
    },
  },
} as const satisfies Record<string, EventSpec>;

export const EXTENSION_CHANNELS = ["chrome", "telegram", "email"] as const;

/**
 * Events the Chrome extension's new tab sends (`apps/extension/js/track.js`).
 * It has no analytics SDK (privacy policy). Each event is one GET to
 * `/api/extension`, tagged `ref=extension` and `utm_*`, with the event name
 * and its params joined into `utm_content` (`trackContent`). The route
 * ignores the query and answers the release JSON, so these show only in
 * Cloudflare request logs, never in GA4 or PostHog. Names match the web rows
 * where the question is the same; the param sets are the extension's own.
 */
export const EXTENSION_EVENTS = {
  page_view: {
    sender: "extension",
    sinks: [],
    question: "How often is the extension's new tab opened?",
    params: {},
  },
  lang_change: {
    sender: "extension",
    sinks: [],
    question: "How often do new-tab readers switch language, and to which?",
    params: { lang: oneOf(LANGS) },
  },
  prefs_change: {
    sender: "extension",
    sinks: [],
    // `to` is `pref_value` on the web row; the extension keeps its own name.
    question: "Which new-tab sections do readers turn on or off?",
    params: {
      pref: oneOf(["categories", "trending", "tldr", "days"]),
      to: oneOf(ON_OFF),
    },
  },
  channel_click: {
    sender: "extension",
    sinks: [],
    question: "Which follow or install link on the new tab gets clicked?",
    params: { channel: oneOf(EXTENSION_CHANNELS), to: slug() },
  },
} as const satisfies Record<string, EventSpec>;

/**
 * Events the iPhone app sends (`apps/ios/AIDRKit/.../AnalyticsClient.swift`).
 * The app has no analytics SDK. It posts a batch to `POST /api/e`, which
 * keeps only these names and params and forwards them to PostHog. They are
 * not `EVENTS` rows because no `track()` call in this app sends them. Names
 * never repeat a website event: the iOS app shares the website's PostHog
 * project, and the Worker adds `platform: "ios"` and `app_version` to each
 * one. A Swift value missing here is dropped, and `ios-events.test.ts` checks
 * the Swift list (`AnalyticsEvent.swift`) against this one. `on` is the enum
 * `on`/`off`: the registry has no boolean kind.
 */
export const IOS_EVENTS = {
  app_open: {
    sender: "ios",
    sinks: ["posthog"],
    question: "How often is the app opened from cold start versus resumed?",
    params: { surface: oneOf(["cold", "warm"]) },
  },
  story_open: {
    sender: "ios",
    sinks: ["posthog"],
    question: "Which app screen do readers open stories from?",
    params: {
      surface: oneOf([
        "feed",
        "today",
        "weeks",
        "calendar",
        "notification",
        "search",
      ]),
    },
  },
  read_original: {
    sender: "ios",
    sinks: ["posthog"],
    question: "Is the summary enough, or do app readers go to the original?",
    params: {},
  },
  open_aidr_page: {
    sender: "ios",
    sinks: ["posthog"],
    question: "How often does a reader open the story's page on aidr.today?",
    params: {},
  },
  share: {
    sender: "ios",
    sinks: ["posthog"],
    question: "Which way do readers share a story: link, image or text?",
    params: { kind: oneOf(["link", "image", "text"]) },
  },
  like: {
    sender: "ios",
    sinks: ["posthog"],
    question: "Do app readers like stories, and take it back?",
    params: { dir: oneOf(["up", "down", "clear"]) },
  },
  language_switch: {
    sender: "ios",
    sinks: ["posthog"],
    question: "Which language do app readers switch to?",
    params: { to: oneOf(LANGS) },
  },
  notify_toggle: {
    sender: "ios",
    sinks: ["posthog"],
    question: "Which notification kinds do readers turn on or off?",
    params: {
      kind: oneOf(["daily", "instant", "trending", "weekly"]),
      on: oneOf(ON_OFF),
    },
  },
  signin: {
    sender: "ios",
    sinks: ["posthog"],
    question: "How many readers start sign-in in the app, and finish it?",
    params: { step: oneOf(["start", "done"]) },
  },
} as const satisfies Record<string, EventSpec>;

type Events = typeof EVENTS;
export type EventName = keyof Events;
export type BrowserEventName = {
  [K in EventName]: Events[K]["sender"] extends "browser" ? K : never;
}[EventName];

/** prefs_change ties each value to its setting, which a flat spec cannot. */
type PrefChangeParams = {
  [P in PrefName]: (typeof PREF_VALUES)[P] extends readonly []
    ? { pref: P }
    : { pref: P; pref_value: (typeof PREF_VALUES)[P][number] };
}[PrefName];

type ParamOverrides = { prefs_change: PrefChangeParams };

export type EventParams<N extends EventName> = N extends keyof ParamOverrides
  ? ParamOverrides[N]
  : ParamsOf<Events[N]["params"]>;

export function isEventName(name: string): name is EventName {
  return Object.hasOwn(EVENTS, name);
}
