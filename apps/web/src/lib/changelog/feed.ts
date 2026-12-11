/**
 * Atom feed of the changelog at /changelog.xml. Built from the same entries
 * as the page, with no database read. English only: ?lang=vi gets the same
 * English feed.
 */
import { absoluteSiteUrl } from "../locale-url";
import { SITE_NAME, SITE_URL } from "../site";
import { escapeXml } from "../sitemap";
import { CHANGELOG_ENTRIES } from "./entries";
import {
  CHANGELOG_FEED_CACHE_CONTROL,
  CHANGELOG_FEED_CONTENT_TYPE,
  CHANGELOG_FEED_PATH,
} from "./feed-path";
import { PRODUCT_LABEL } from "./taxonomy";
import type { ChangelogEntry } from "./types";

export const CHANGELOG_FEED_LIMIT = 60;

const TITLE = `${SITE_NAME} changelog`;

export const CHANGELOG_FEED_URL = absoluteSiteUrl(CHANGELOG_FEED_PATH, "en");

export function changelogEntryUrl(entry: ChangelogEntry): string {
  return `${absoluteSiteUrl("/changelog", "en")}#${entry.id}`;
}

function atomDate(date: string): string {
  return `${date.length === 7 ? `${date}-01` : date}T00:00:00Z`;
}

function summary(entry: ChangelogEntry): string {
  return [entry.text, ...entry.items.map((item) => item.en)]
    .filter(Boolean)
    .join(" ");
}

export function buildChangelogAtom(
  entries: ChangelogEntry[] = CHANGELOG_ENTRIES
): string {
  const shown = entries.slice(0, CHANGELOG_FEED_LIMIT);
  const page = absoluteSiteUrl("/changelog", "en");
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">`,
    `  <title>${escapeXml(TITLE)}</title>`,
    `  <id>${escapeXml(page)}</id>`,
    '  <link rel="self" type="application/atom+xml" href="' +
      escapeXml(CHANGELOG_FEED_URL) +
      '"/>',
    `  <link rel="alternate" type="text/html" href="${escapeXml(page)}"/>`,
    `  <updated>${atomDate(shown[0]?.date ?? "1970-01-01")}</updated>`,
    `  <author><name>${escapeXml(SITE_NAME)}</name></author>`,
  ];
  for (const entry of shown) {
    const url = changelogEntryUrl(entry);
    lines.push(
      "  <entry>",
      `    <title>${escapeXml(entry.title)}</title>`,
      // Stable when the page moves. "en" was the English feed's id before
      // the feed went English only, so its readers see nothing as new.
      `    <id>${escapeXml(`${SITE_URL}/changelog/en/${entry.id}`)}</id>`,
      '    <link rel="alternate" type="text/html" href="' +
        escapeXml(url) +
        '"/>',
      `    <updated>${atomDate(entry.date)}</updated>`,
      '    <category term="' +
        escapeXml(entry.product) +
        '" label="' +
        escapeXml(PRODUCT_LABEL[entry.product]) +
        '"/>',
      `    <summary>${escapeXml(summary(entry))}</summary>`,
      "  </entry>"
    );
  }
  lines.push("</feed>", "");
  return lines.join("\n");
}

export function changelogFeedResponse(): Response {
  return new Response(buildChangelogAtom(), {
    headers: {
      "Content-Type": CHANGELOG_FEED_CONTENT_TYPE,
      "Cache-Control": CHANGELOG_FEED_CACHE_CONTROL,
      "Content-Language": "en",
    },
  });
}
