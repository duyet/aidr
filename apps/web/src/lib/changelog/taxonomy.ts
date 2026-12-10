import type { Bilingual } from "../releases/types";
import type { ChangelogItem, ChangelogProduct, ChangelogStage } from "./types";

export const PRODUCT_LABEL: Record<ChangelogProduct, Bilingual> = {
  website: { en: "Website", vi: "Trang web" },
  models: { en: "Models & ranking", vi: "Model và xếp hạng" },
  api: { en: "API & MCP", vi: "API và MCP" },
  cli: { en: "CLI", vi: "CLI" },
  ios: { en: "iPhone app", vi: "Ứng dụng iPhone" },
  extension: { en: "Chrome extension", vi: "Tiện ích Chrome" },
  channels: { en: "Email & Telegram", vi: "Email và Telegram" },
};

export const STAGE_LABEL: Record<ChangelogStage, Bilingual> = {
  new: { en: "New", vi: "Mới" },
  improved: { en: "Improved", vi: "Cải tiến" },
  fixed: { en: "Fixed", vi: "Đã sửa" },
};

interface Topic {
  key: string;
  label: Bilingual;
  /** Tested against the English title, text and items. */
  match: RegExp;
}

export const TOPICS: Topic[] = [
  {
    key: "home",
    label: { en: "Home page", vi: "Trang chủ" },
    match: /home ?page|card grid|ranked list/i,
  },
  {
    key: "story",
    label: { en: "Story page", vi: "Trang tin" },
    match: /story page|story dialog|reader view/i,
  },
  {
    key: "search",
    label: { en: "Search", vi: "Tìm kiếm" },
    match: /\bsearch/i,
  },
  {
    key: "archive",
    label: { en: "Archive", vi: "Lưu trữ" },
    match: /archive|calendar|week page|weekly|past edition/i,
  },
  {
    key: "summaries",
    label: { en: "Summaries", vi: "Tóm tắt" },
    match: /summar|TL;DR|digest/i,
  },
  {
    key: "vietnamese",
    label: { en: "Vietnamese", vi: "Tiếng Việt" },
    match: /translat|vietnamese/i,
  },
  {
    key: "ranking",
    label: { en: "Ranking", vi: "Xếp hạng" },
    match: /\brank|\bscor/i,
  },
  {
    key: "grouping",
    label: { en: "Story grouping", vi: "Gom tin" },
    match: /grouping|cluster|duplicate|\bmerge/i,
  },
  {
    key: "cards",
    label: { en: "Share cards", vi: "Thẻ chia sẻ" },
    match: /share card|day card|sharing card|preview image|share image/i,
  },
  {
    key: "video",
    label: { en: "Video", vi: "Video" },
    match: /\bvideo|\bfilm/i,
  },
  {
    key: "sources",
    label: { en: "Sources", vi: "Nguồn tin" },
    match: /\bsources?\b/i,
  },
  {
    key: "reading",
    label: { en: "Reading settings", vi: "Tùy chỉnh đọc" },
    match: /\btheme|dark mode|\bfont|text size|density/i,
  },
  {
    key: "speed",
    label: { en: "Speed", vi: "Tốc độ" },
    match: /faster|\bspeed|loads? in|quicker/i,
  },
  {
    key: "accounts",
    label: { en: "Accounts", vi: "Tài khoản" },
    match: /sign[ -]in|\baccount/i,
  },
];

export const TOPIC_LABEL: Record<string, Bilingual> = Object.fromEntries(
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

const COUNT_WORD: Record<ChangelogStage, Bilingual> = {
  new: { en: "new", vi: "mục mới" },
  improved: { en: "improved", vi: "cải tiến" },
  fixed: { en: "fixed", vi: "lỗi đã sửa" },
};

/** "2 new, 3 fixed." in both languages, from the item stages alone, so the
 * Vietnamese page has a true line for a release whose items are not
 * translated yet. */
export function countSummary(items: ChangelogItem[]): Bilingual {
  const parts = (["new", "improved", "fixed"] as const)
    .map((stage) => ({
      stage,
      n: items.filter((item) => item.stage === stage).length,
    }))
    .filter((part) => part.n > 0);
  const line = (lang: "en" | "vi") =>
    parts.map((part) => `${part.n} ${COUNT_WORD[part.stage][lang]}`).join(", ");
  return { en: `${line("en")}.`, vi: `${line("vi")}.` };
}

/** First sentence and the rest. Used for notes written as one paragraph. */
export function splitLead(text: string): { title: string; rest: string } {
  const m = text.match(/^(.*?[.!?])\s+(.*)$/s);
  if (!m) return { title: text.replace(/[.]$/, ""), rest: "" };
  return { title: m[1].replace(/[.]$/, ""), rest: m[2] };
}
