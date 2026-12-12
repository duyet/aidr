import {
  digestCampaign,
  postContent,
  STORY_CAMPAIGN,
  type UtmTag,
  withUtm,
} from "../../worker/utm.js";
import { splitParagraphs } from "../components/story/lib";
import { dayArchivePath } from "./day-archive";
import { localizedTitle } from "./display-title";
import { formatDayHeading } from "./lang";
import { absoluteSiteUrl } from "./locale-url";
import { storyPath } from "./slug";
import type { FeedItem, Lang } from "./types";

type ShareItem = Pick<FeedItem, "id" | "title" | "title_vi" | "source_lang">;

export type StoryStyle = { font?: "sans" | "serif"; fontSize?: number };

function styleQuery(style?: StoryStyle): string {
  const parts: string[] = [];
  if (style?.font && style.font !== "sans") parts.push(`font=${style.font}`);
  if (style?.fontSize != null && style.fontSize !== 1) {
    parts.push(`fs=${String(Math.round(style.fontSize * 100) / 100)}`);
  }
  return parts.length > 0 ? `&${parts.join("&")}` : "";
}

export const DAY_SHARE_LIMIT = 10;

function shareTag(campaign: string, content: string): UtmTag {
  return { source: "share", medium: "social", campaign, content };
}

function storyLine(item: ShareItem, lang: Lang, tag: UtmTag): string {
  const url = withUtm(absoluteSiteUrl(storyPath(item), lang), tag);
  return `${localizedTitle(item, lang).text}\n${url}`;
}

export function storyShareText(item: ShareItem, lang: Lang): string {
  return storyLine(
    item,
    lang,
    shareTag(STORY_CAMPAIGN, postContent("copy", item.id))
  );
}

export function dayShareText(
  date: string,
  items: readonly ShareItem[],
  lang: Lang
): string {
  const campaign = digestCampaign(date);
  const heading =
    lang === "vi"
      ? `Tin AI nổi bật, ${formatDayHeading(date, lang)}`
      : `Top AI stories, ${formatDayHeading(date, lang)}`;
  const stories = items
    .slice(0, DAY_SHARE_LIMIT)
    .map(
      (item, i) =>
        `${i + 1}. ${storyLine(item, lang, shareTag(campaign, postContent("list", item.id)))}`
    );
  const dayUrl = withUtm(
    absoluteSiteUrl(dayArchivePath(date), lang),
    shareTag(campaign, "all")
  );
  const more =
    lang === "vi" ? `Xem tất cả: ${dayUrl}` : `All stories: ${dayUrl}`;
  return [heading, ...stories, more].join("\n\n");
}

export const STORY_POST_FORMATS = ["aidr", "title", "x"] as const;
export type StoryPostFormat = (typeof STORY_POST_FORMATS)[number];

type PostItem = ShareItem & {
  summary: string | null;
  summary_vi: string | null;
};

export const X_POST_LIMIT = 280;

function storyLink(
  item: ShareItem,
  lang: Lang,
  slot: string,
  style?: StoryStyle
): string {
  return (
    withUtm(
      absoluteSiteUrl(storyPath(item), lang),
      shareTag(STORY_CAMPAIGN, postContent(slot, item.id))
    ) + styleQuery(style)
  );
}

export function storyShareLink(
  item: ShareItem,
  lang: Lang,
  style?: StoryStyle
): string {
  return storyLink(item, lang, "link", style);
}

export function storySummaryFor(item: PostItem, lang: Lang): string {
  const text =
    lang === "vi" && item.summary_vi?.trim() ? item.summary_vi : item.summary;
  return splitParagraphs(text).join(" ");
}

export function trimToLength(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  if (max < 2) return "";
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  const head = space > cut.length / 2 ? cut.slice(0, space) : cut;
  return `${head.replace(/[\s,.;:-]+$/u, "")}…`;
}

export function storyPostText(
  item: PostItem,
  lang: Lang,
  format: StoryPostFormat,
  style?: StoryStyle
): string {
  if (format === "title") return storyShareText(item, lang);
  const title = localizedTitle(item, lang).text;
  if (format === "x") {
    const url = storyLink(item, lang, "x", style);
    const room = X_POST_LIMIT - Array.from(url).length - 1;
    return `${trimToLength(title, room)}\n${url}`;
  }
  const url = storyLink(item, lang, "aidr", style);
  const summary = storySummaryFor(item, lang);
  return summary
    ? `${title}\n\nAI;DR: ${summary}\n\n${url}`
    : `${title}\n${url}`;
}
