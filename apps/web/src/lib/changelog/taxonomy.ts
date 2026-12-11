import type { ChangelogItem, ChangelogProduct, ChangelogStage } from "./types";

/** In the taxonomy module, not the page, so the /changelog head (which is
 *  not code split) does not pull the page and its entries into the root. */
export const CHANGELOG_DESCRIPTION =
  "What changed in AI;DR, newest first: the website, the models and ranking, the API and MCP server, the iPhone app, the Chrome extension, and the email and Telegram posts.";

export const PRODUCT_LABEL: Record<ChangelogProduct, string> = {
  website: "Website",
  models: "Models & ranking",
  api: "API & MCP",
  cli: "CLI",
  ios: "iPhone app",
  extension: "Chrome extension",
  channels: "Email & Telegram",
};

export const STAGE_LABEL: Record<ChangelogStage, string> = {
  new: "New",
  improved: "Improved",
  fixed: "Fixed",
};

interface Topic {
  key: string;
  label: string;
  /** Tested against the English title, text and items. */
  match: RegExp;
}

export const TOPICS: Topic[] = [
  {
    key: "home",
    label: "Home page",
    match: /home ?page|card grid|ranked list/i,
  },
  {
    key: "story",
    label: "Story page",
    match: /story page|story dialog|reader view/i,
  },
  {
    key: "search",
    label: "Search",
    match: /\bsearch/i,
  },
  {
    key: "archive",
    label: "Archive",
    match: /archive|calendar|week page|weekly|past edition/i,
  },
  {
    key: "summaries",
    label: "Summaries",
    match: /summar|TL;DR|digest/i,
  },
  {
    key: "vietnamese",
    label: "Vietnamese",
    match: /translat|vietnamese/i,
  },
  {
    key: "ranking",
    label: "Ranking",
    match: /\brank|\bscor/i,
  },
  {
    key: "grouping",
    label: "Story grouping",
    match: /grouping|cluster|duplicate|\bmerge/i,
  },
  {
    key: "cards",
    label: "Share cards",
    match: /share card|day card|sharing card|preview image|share image/i,
  },
  {
    key: "video",
    label: "Video",
    match: /\bvideo|\bfilm/i,
  },
  {
    key: "sources",
    label: "Sources",
    match: /\bsources?\b/i,
  },
  {
    key: "reading",
    label: "Reading settings",
    match: /\btheme|dark mode|\bfont|text size|density/i,
  },
  {
    key: "speed",
    label: "Speed",
    match: /faster|\bspeed|loads? in|quicker/i,
  },
  {
    key: "accounts",
    label: "Accounts",
    match: /sign[ -]in|\baccount/i,
  },
];

export const TOPIC_LABEL: Record<string, string> = Object.fromEntries(
  TOPICS.map((topic) => [topic.key, topic.label])
);

export function topicsOf(english: string): string[] {
  return TOPICS.filter((topic) => topic.match.test(english)).map(
    (topic) => topic.key
  );
}

/** Model ids as the entries write them: vendor/model. The vendor list keeps
 * "image/text" and file paths out. */
const MODEL_ID =
  /\b(?:google|openai|deepseek|z-ai|typesafe|anthropic|poolside|nvidia)\/[a-z0-9][a-z0-9.-]*[a-z0-9]/g;

export function modelsOf(english: string): string[] {
  return [...new Set(english.match(MODEL_ID) ?? [])].sort();
}

/** A release with a feature is New; one with only speed work is Improved;
 * the rest are Fixed. */
export function stageOf(items: ChangelogItem[]): ChangelogStage {
  if (items.some((item) => item.stage === "new")) return "new";
  if (items.some((item) => item.stage === "improved")) return "improved";
  return "fixed";
}

/** First sentence and the rest. Used for notes written as one paragraph. */
export function splitLead(text: string): { title: string; rest: string } {
  const m = text.match(/^(.*?[.!?])\s+(.*)$/s);
  if (!m) return { title: text.replace(/[.]$/, ""), rest: "" };
  return { title: m[1].replace(/[.]$/, ""), rest: m[2] };
}
