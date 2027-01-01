import {
  DEFAULT_TLDR_VIEW,
  TLDR_VIEWS,
  type TldrView,
} from "@aidr/libs/reader-view";
import {
  DEFAULT_THEME,
  parseThemeId,
  THEME_IDS,
  THEME_STORAGE_KEY,
  type ThemeId,
} from "@aidr/ui/themes";
import { createContext, useContext } from "react";
import { cleanInterests, type InterestId } from "./interests";
import {
  DEFAULT_SUMMARY_LENGTH,
  SUMMARY_LENGTHS,
  type SummaryLength,
} from "./summary-length";

export type ReaderFont = "sans" | "serif";
export type ReaderDensity =
  | "dense"
  | "compact"
  | "medium"
  | "comfortable"
  | "relaxed"
  | "spacious"
  | "airy";

export const READER_DENSITIES: ReaderDensity[] = [
  "dense",
  "compact",
  "medium",
  "comfortable",
  "relaxed",
  "spacious",
  "airy",
];
export type ReaderBg = "default" | "cream" | "gray" | "dark" | "black";
export type TldrCount = 8 | 12 | 16;

export const READER_FONTS = [
  "sans",
  "serif",
] as const satisfies readonly ReaderFont[];
export const READER_BGS = [
  "default",
  "cream",
  "gray",
  "dark",
  "black",
] as const satisfies readonly ReaderBg[];
export const TLDR_COUNTS = [8, 12, 16] as const satisfies readonly TldrCount[];

export const LAYOUTS = ["compact", "comfortable", "newspaper"] as const;
export type Layout = (typeof LAYOUTS)[number];

/** How the day's stories are arranged. Mix is the front page as it is today. */
export const FEED_VIEWS = ["mix", "list", "grid"] as const;
export type FeedView = (typeof FEED_VIEWS)[number];

/** What a story in the home brief shows before it is opened. */
export const BRIEF_VIEWS = ["photos", "text", "titles"] as const;
export type BriefView = (typeof BRIEF_VIEWS)[number];

export const ACCENTS = ["yellow", "blue", "green", "rose", "violet"] as const;
export type Accent = (typeof ACCENTS)[number];

export const HIGHLIGHTS = ["topic", "one", "none"] as const;
export type Highlight = (typeof HIGHLIGHTS)[number];

export const BILINGUAL_FIRSTS = ["vi", "en"] as const;
export type BilingualFirst = (typeof BILINGUAL_FIRSTS)[number];

export const TLDR_COLS = [1, 2, 3] as const;
export type TldrCols = (typeof TLDR_COLS)[number];

export { TLDR_VIEWS, type TldrView };

export const NEWS_COLS = [2, 3] as const;
export type NewsCols = (typeof NEWS_COLS)[number];

export const FEED_DAYS = [1, 3, 7] as const;
export type FeedDays = (typeof FEED_DAYS)[number];

export type SectionKey = "trending" | "tldr" | "days" | "categories";

export interface ReaderSections {
  trending: boolean;
  tldr: boolean;
  days: boolean;
  categories: boolean;
}

export interface Prefs {
  font: ReaderFont;
  headFont: ReaderFont;
  fontSize: number;
  density: ReaderDensity;
  bg: ReaderBg;
  skin: ThemeId;
  sections: ReaderSections;
  sectionOrder: SectionKey[];
  tldrCount: TldrCount;
  bilingualDialog: boolean;
  layout: Layout;
  feedView: FeedView;
  briefView: BriefView;
  accent: Accent;
  highlight: Highlight;
  bilingualFirst: BilingualFirst;
  bilingual: boolean;
  tldrCols: TldrCols;
  tldrView: TldrView;
  newsCols: NewsCols;
  thumbs: boolean;
  votes: boolean;
  sidebar: boolean;
  summaries: boolean;
  summaryLength: SummaryLength;
  feedDays: FeedDays;
  infiniteDays: boolean;
  interests: InterestId[];
  onlyMyTopics: boolean;
  topicsPromptDismissed: boolean;
}

export const DEFAULT_SECTION_ORDER: SectionKey[] = [
  "categories",
  "trending",
  "tldr",
  "days",
];

export const DEFAULT_PREFS: Prefs = {
  font: "sans",
  fontSize: 1,
  density: "medium",
  bg: "default",
  skin: DEFAULT_THEME,
  sections: { trending: true, tldr: true, days: true, categories: true },
  sectionOrder: [...DEFAULT_SECTION_ORDER],
  tldrCount: 8,
  bilingualDialog: false,
  headFont: "sans",
  layout: "compact",
  feedView: "mix",
  briefView: "text",
  accent: "yellow",
  highlight: "topic",
  bilingualFirst: "vi",
  bilingual: false,
  tldrCols: 2,
  tldrView: DEFAULT_TLDR_VIEW,
  newsCols: 2,
  thumbs: true,
  votes: false,
  sidebar: true,
  summaries: false,
  summaryLength: DEFAULT_SUMMARY_LENGTH,
  feedDays: 3,
  infiniteDays: false,
  interests: [],
  onlyMyTopics: false,
  topicsPromptDismissed: false,
};

const STORAGE_KEY = "news_prefs";
const FONT_SIZE_MIN = 0.85;
const FONT_SIZE_MAX = 1.25;

const PREF_CHOICES = {
  font: READER_FONTS,
  headFont: READER_FONTS,
  bg: READER_BGS,
  skin: THEME_IDS,
  density: READER_DENSITIES,
  tldrCount: TLDR_COUNTS,
  layout: LAYOUTS,
  feedView: FEED_VIEWS,
  briefView: BRIEF_VIEWS,
  accent: ACCENTS,
  highlight: HIGHLIGHTS,
  bilingualFirst: BILINGUAL_FIRSTS,
  tldrCols: TLDR_COLS,
  tldrView: TLDR_VIEWS,
  newsCols: NEWS_COLS,
  feedDays: FEED_DAYS,
  summaryLength: SUMMARY_LENGTHS,
} as const satisfies { [K in keyof Prefs]?: readonly Prefs[K][] };

type ChoicePref = keyof typeof PREF_CHOICES;
type FlagPref = {
  [K in keyof Prefs]: Prefs[K] extends boolean ? K : never;
}[keyof Prefs];

function choice<K extends ChoicePref>(
  saved: Record<string, unknown>,
  key: K
): Prefs[K] {
  const allowed: readonly unknown[] = PREF_CHOICES[key];
  return allowed.includes(saved[key])
    ? (saved[key] as Prefs[K])
    : DEFAULT_PREFS[key];
}

function flag(saved: Record<string, unknown>, key: FlagPref): boolean {
  const value = saved[key];
  return typeof value === "boolean" ? value : DEFAULT_PREFS[key];
}

function clampFontSize(value: unknown): number {
  const n =
    typeof value === "number" && Number.isFinite(value)
      ? value
      : DEFAULT_PREFS.fontSize;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, n));
}

export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return DEFAULT_PREFS;
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return DEFAULT_PREFS;
  }
  if (typeof saved !== "object" || saved === null) return DEFAULT_PREFS;
  const s = saved as Record<string, unknown>;
  const order = Array.isArray(s.sectionOrder)
    ? (s.sectionOrder as unknown[]).filter(
        (k): k is SectionKey =>
          typeof k === "string" && k in DEFAULT_PREFS.sections
      )
    : null;
  const sectionOrder: SectionKey[] = order
    ? [
        ...order.filter((k) => DEFAULT_SECTION_ORDER.includes(k)),
        ...DEFAULT_SECTION_ORDER.filter((k) => !order.includes(k)),
      ]
    : [...DEFAULT_SECTION_ORDER];
  const sections =
    typeof s.sections === "object" && s.sections !== null
      ? (s.sections as Partial<ReaderSections>)
      : {};
  return {
    font: choice(s, "font"),
    headFont: choice(s, "headFont"),
    fontSize: clampFontSize(s.fontSize),
    density: choice(s, "density"),
    bg: choice(s, "bg"),
    skin: choice(s, "skin"),
    sections: { ...DEFAULT_PREFS.sections, ...sections },
    sectionOrder,
    tldrCount: choice(s, "tldrCount"),
    bilingualDialog: flag(s, "bilingualDialog"),
    bilingual: flag(s, "bilingual"),
    layout: choice(s, "layout"),
    feedView: choice(s, "feedView"),
    briefView: choice(s, "briefView"),
    accent: choice(s, "accent"),
    highlight: choice(s, "highlight"),
    bilingualFirst: choice(s, "bilingualFirst"),
    tldrCols: choice(s, "tldrCols"),
    tldrView: choice(s, "tldrView"),
    newsCols: choice(s, "newsCols"),
    thumbs: flag(s, "thumbs"),
    votes: flag(s, "votes"),
    sidebar: flag(s, "sidebar"),
    summaries: flag(s, "summaries"),
    summaryLength: choice(s, "summaryLength"),
    feedDays: choice(s, "feedDays"),
    infiniteDays: flag(s, "infiniteDays"),
    interests: cleanInterests(s.interests),
    onlyMyTopics: flag(s, "onlyMyTopics"),
    topicsPromptDismissed: flag(s, "topicsPromptDismissed"),
  };
}

export function loadPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    return {
      ...parsePrefs(localStorage.getItem(STORAGE_KEY)),
      skin: parseThemeId(localStorage.getItem(THEME_STORAGE_KEY)),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function applySkin(id: ThemeId): void {
  if (typeof document === "undefined") return;
  if (id === DEFAULT_THEME) delete document.documentElement.dataset.skin;
  else document.documentElement.dataset.skin = id;
}

/** Mix is the absence of the attribute, same as the default skin. */
export function applyFeedView(view: FeedView): void {
  if (typeof document === "undefined") return;
  if (view === "mix") delete document.documentElement.dataset.feedView;
  else document.documentElement.dataset.feedView = view;
}

/**
 * Added before <head> by ssr-head.ts, outside React, so it runs before the
 * body paints and hydration never sees it. Reads the saved feed and brief views
 * and sets `html[data-feed-view]` and `html[data-brief-view]`. The server always
 * sends mix and text, so `data-feed-pending` hides the stories until the page
 * has drawn the saved views.
 * The default writes nothing. It never throws when storage is blocked.
 */
export const FEED_VIEW_BOOT_SCRIPT = `try{var p=JSON.parse(localStorage.getItem("${STORAGE_KEY}")||"null");var v=p&&p.feedView,b=p&&p.briefView,d=document.documentElement.dataset;if(v==="list"||v==="grid"){d.feedView=v;d.feedPending=""}if(b==="photos"||b==="titles"){d.briefView=b;d.feedPending=""}}catch(e){}`;

export function savePrefs(prefs: Prefs): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    localStorage.setItem(THEME_STORAGE_KEY, prefs.skin);
  } catch {}
  applySkin(prefs.skin);
}

const DENSITY_PAD: Record<ReaderDensity, string> = {
  dense: "0.375rem",
  compact: "0.5rem",
  medium: "0.625rem",
  comfortable: "0.75rem",
  relaxed: "0.9rem",
  spacious: "1.125rem",
  airy: "1.375rem",
};

const DENSITY_TYPESET: Record<
  ReaderDensity,
  { leading: string; leadingDark: string; flow: string }
> = {
  dense: { leading: "1.45", leadingDark: "1.55", flow: "0.8em" },
  compact: { leading: "1.55", leadingDark: "1.65", flow: "0.95em" },
  medium: { leading: "1.62", leadingDark: "1.72", flow: "1.1em" },
  comfortable: { leading: "1.7", leadingDark: "1.8", flow: "1.25em" },
  relaxed: { leading: "1.8", leadingDark: "1.9", flow: "1.4em" },
  spacious: { leading: "1.9", leadingDark: "2", flow: "1.6em" },
  airy: { leading: "2", leadingDark: "2.1", flow: "1.85em" },
};

export function readerCssVars(prefs: Prefs): Record<string, string> {
  const rhythm = DENSITY_TYPESET[prefs.density];
  return {
    "--reader-font-size": String(clampFontSize(prefs.fontSize)),
    "--reader-pad": DENSITY_PAD[prefs.density],
    "--reader-leading": rhythm.leading,
    "--reader-leading-dark": rhythm.leadingDark,
    "--reader-flow": rhythm.flow,
  };
}

const onOff = (value: boolean) => (value ? "on" : "off");

export function readerDataAttrs(
  prefs: Prefs
): Record<`data-${string}`, string> {
  return {
    "data-reader-bg": prefs.bg,
    "data-layout": prefs.layout,
    "data-feed-view": prefs.feedView,
    "data-accent": prefs.accent,
    "data-highlight": prefs.highlight,
    "data-tldr-cols": String(prefs.tldrCols),
    "data-news-cols": String(prefs.newsCols),
    "data-thumbs": onOff(prefs.thumbs),
    "data-summaries": onOff(prefs.summaries),
    "data-head-font": prefs.headFont,
    "data-bilingual": onOff(prefs.bilingual),
  };
}

export function applyReaderTheme(bg: ReaderBg): void {
  if (typeof document === "undefined") return;
  const wantsDark = bg === "dark" || bg === "black";
  const next = wantsDark ? "dark" : "light";
  document.documentElement.classList.toggle("dark", wantsDark);
  try {
    localStorage.setItem("theme", next);
    window.dispatchEvent(
      new StorageEvent("storage", { key: "theme", newValue: next })
    );
  } catch {}
}

export interface PrefsContextValue {
  prefs: Prefs;
  setPrefs: (update: Partial<Prefs>) => void;
}

export const PrefsContext = createContext<PrefsContextValue>({
  prefs: DEFAULT_PREFS,
  setPrefs: () => {},
});

export function usePrefs(): PrefsContextValue {
  return useContext(PrefsContext);
}
