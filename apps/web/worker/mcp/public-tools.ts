// The only place an anonymous MCP call reaches D1, through the same public read helpers as the REST API,
// so agent answers never drift from it. worker/admin/mcp.ts validates name and arguments first, so a
// rejected argument never reaches D1.

import { dayArchivePath, parseArchiveDate } from "../../src/lib/day-archive.js";
import { renderDayMarkdown } from "../../src/lib/day-markdown.js";
import type { DbReader } from "../../src/lib/db.js";
import { getDayArchive, getFeed } from "../../src/lib/feed-queries.js";
import { absoluteSiteUrl } from "../../src/lib/locale-url.js";
import { localizePublicDigest } from "../../src/lib/public-api.js";
import { getPublicDigest } from "../../src/lib/public-queries.js";
import {
  boundSearchResult,
  exceedsReadResultBound,
  projectDigestBullets,
  projectSearchResult,
} from "../../src/lib/public-read-results.js";
import type {
  GetAiDigestArgs,
  GetDayEditionArgs,
  GetStoryArgs,
  LatestNewsArgs,
  PublicReadToolName,
  SearchNewsArgs,
} from "../../src/lib/public-read-tools.js";
import {
  renderStoryMarkdown,
  STORY_MARKDOWN_FORMAT,
  STORY_MARKDOWN_MAX_RESPONSE_BYTES,
  storyMarkdownCanonicalUrl,
} from "../../src/lib/story-markdown.js";
import { getStoryCandidates } from "../../src/lib/story-queries.js";
import type { FeedItem } from "../../src/lib/types.js";

type PublicReadResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

// Same object as GET /api/public; only updatedAt differs between calls.
async function runLatestAiNews(
  reader: DbReader,
  args: LatestNewsArgs
): Promise<PublicReadResult> {
  const digest = localizePublicDigest(await getPublicDigest(reader), args.lang);
  return { ok: true, value: digest };
}

async function runSearchNews(
  reader: DbReader,
  args: SearchNewsArgs
): Promise<PublicReadResult> {
  const feed = await getFeed(reader, {
    ...(args.q === undefined ? {} : { q: args.q }),
    ...(args.days === undefined ? {} : { days: args.days }),
    ...(args.category === undefined ? {} : { category: args.category }),
    ...(args.before === undefined ? {} : { before: args.before }),
  });
  return boundSearchResult(projectSearchResult(feed, args.lang));
}

async function runGetAiDigest(
  reader: DbReader,
  args: GetAiDigestArgs
): Promise<PublicReadResult> {
  const digest = await getPublicDigest(reader);
  return { ok: true, value: projectDigestBullets(digest, args.lang) };
}

async function runGetDayEdition(
  reader: DbReader,
  args: GetDayEditionArgs,
  nowMs: number = Date.now()
): Promise<PublicReadResult> {
  const date = parseArchiveDate(args.date, nowMs);
  if (!date) {
    return { ok: false, error: "that date is in the future." };
  }
  const archive = await getDayArchive(reader, date);
  if (!archive.day && !archive.tldr) {
    return { ok: false, error: "no stories were published on that day." };
  }
  const markdown = renderDayMarkdown(archive, args.lang);
  if (exceedsReadResultBound(markdown)) {
    return {
      ok: false,
      error:
        "the day edition is larger than the public read bound; read " +
        `${absoluteSiteUrl(`/date/${date}.md`, args.lang)} instead.`,
    };
  }
  return {
    ok: true,
    value: {
      date,
      lang: args.lang,
      markdown,
      permalink: absoluteSiteUrl(dayArchivePath(date), args.lang),
    },
  };
}

export async function readStoryPayload(
  reader: DbReader,
  args: GetStoryArgs
): Promise<
  | { ok: true; value: { id: string; markdown: string; permalink: string } }
  | { ok: false; error: string }
> {
  // Two candidates is all the Markdown contract needs to detect a prefix
  // collision — the same bounded lookup `/api/story/{id}.md` performs.
  const candidates = await getStoryCandidates(reader, args.id, 2);
  if (candidates.length > 1) {
    return {
      ok: false,
      error:
        "ambiguous story id: that prefix matches more than one published " +
        "story. Use a longer prefix. aidr never picks a 'closest' story.",
    };
  }
  const item: FeedItem | undefined = candidates[0];
  if (!item) {
    return { ok: false, error: "no published story matched that id." };
  }
  if (args.id.length > 8) {
    // A longer prefix is only safe when its own 8-character canonical
    // target is unique and identical, exactly as the 308 canonicalization
    // in `/api/story/{id}.md` requires.
    const canonical = await getStoryCandidates(reader, args.id.slice(0, 8), 2);
    if (canonical.length > 1 || canonical[0]?.id !== item.id) {
      return {
        ok: false,
        error:
          "ambiguous story id: that prefix cannot be canonicalized to one " +
          "unique 8-character story. Use the 8-character prefix itself.",
      };
    }
  }
  return { ok: true, value: buildStoryPayload(item, args.lang) };
}

function buildStoryPayload(item: FeedItem, lang: GetStoryArgs["lang"]) {
  return {
    id: item.id,
    markdown: renderStoryMarkdown(item, lang),
    permalink: storyMarkdownCanonicalUrl(item, lang),
    format: STORY_MARKDOWN_FORMAT,
  };
}

async function runGetStory(
  reader: DbReader,
  args: GetStoryArgs
): Promise<PublicReadResult> {
  const story = await readStoryPayload(reader, args);
  if (!story.ok) return story;
  // 413 arm of /api/story/{id}.md: refuse oversized rows, never truncate a body an agent may quote.
  if (story.value.markdown.length === 0) {
    return { ok: false, error: "story has no renderable Markdown." };
  }
  if (exceedsReadResultBound(story.value.markdown)) {
    return {
      ok: false,
      error:
        "story representation is larger than the public read bound and was " +
        "refused rather than truncated.",
    };
  }
  return { ok: true, value: story.value };
}

export async function runPublicReadTool(
  reader: DbReader,
  name: PublicReadToolName,
  args: unknown
): Promise<PublicReadResult> {
  switch (name) {
    case "latest_ai_news":
      return runLatestAiNews(reader, args as LatestNewsArgs);
    case "search_news":
      return runSearchNews(reader, args as SearchNewsArgs);
    case "get_story":
      return runGetStory(reader, args as GetStoryArgs);
    case "get_ai_digest":
      return runGetAiDigest(reader, args as GetAiDigestArgs);
    case "get_day_edition":
      return runGetDayEdition(reader, args as GetDayEditionArgs);
  }
}

export { STORY_MARKDOWN_FORMAT, STORY_MARKDOWN_MAX_RESPONSE_BYTES };
