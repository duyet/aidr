/**
 * Atom feed of the changelog at /changelog.xml?lang=en|vi. Built from the
 * same entries as the page, with no database read.
 */
import { absoluteSiteUrl } from "../locale-url";
import { SITE_NAME, SITE_URL } from "../site";
import { escapeXml } from "../sitemap";
import type { Lang } from "../types";
import { CHANGELOG_ENTRIES } from "./entries";
import {
  CHANGELOG_FEED_CACHE_CONTROL,
  CHANGELOG_FEED_CONTENT_TYPE,
  CHANGELOG_FEED_PATH,
} from "./feed-path";
import { PRODUCT_LABEL } from "./taxonomy";
import type { ChangelogEntry } from "./types";

export const CHANGELOG_FEED_LIMIT = 60;

const TITLE = {
  en: `${SITE_NAME} changelog`,
  vi: `Nhật ký thay đổi của ${SITE_NAME}`,
};

export function changelogFeedUrl(lang: Lang): string {
  return absoluteSiteUrl(CHANGELOG_FEED_PATH, lang);
}

export function changelogEntryUrl(entry: ChangelogEntry, lang: Lang): string {
  return `${absoluteSiteUrl("/changelog", lang)}#${entry.id}`;
}

function atomDate(date: string): string {
  return `${date.length === 7 ? `${date}-01` : date}T00:00:00Z`;
}

function summary(entry: ChangelogEntry, lang: Lang): string {
  const items = entry.items
    .map((item) => (lang === "vi" ? item.vi : item.en))
    .filter(Boolean);
  return [entry.text[lang], ...items].filter(Boolean).join(" ");
}

export function buildChangelogAtom(
  lang: Lang,
  entries: ChangelogEntry[] = CHANGELOG_ENTRIES
): string {
  const shown = entries.slice(0, CHANGELOG_FEED_LIMIT);
  const page = absoluteSiteUrl("/changelog", lang);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${lang}">`,
    `  <title>${escapeXml(TITLE[lang])}</title>`,
    `  <id>${escapeXml(page)}</id>`,
    '  <link rel="self" type="application/atom+xml" href="' +
      escapeXml(changelogFeedUrl(lang)) +
      '"/>',
    `  <link rel="alternate" type="text/html" href="${escapeXml(page)}"/>`,
    `  <updated>${atomDate(shown[0]?.date ?? "1970-01-01")}</updated>`,
    `  <author><name>${escapeXml(SITE_NAME)}</name></author>`,
  ];
  for (const entry of shown) {
    const url = changelogEntryUrl(entry, lang);
    lines.push(
      "  <entry>",
      `    <title>${escapeXml(entry.title[lang])}</title>`,
      // One id per entry and language, stable when the page moves.
      "    <id>" +
        escapeXml(`${SITE_URL}/changelog/${lang}/${entry.id}`) +
        "</id>",
      '    <link rel="alternate" type="text/html" href="' +
        escapeXml(url) +
        '"/>',
      `    <updated>${atomDate(entry.date)}</updated>`,
      '    <category term="' +
        escapeXml(entry.product) +
        '" label="' +
        escapeXml(PRODUCT_LABEL[entry.product][lang]) +
        '"/>',
      `    <summary>${escapeXml(summary(entry, lang))}</summary>`,
      "  </entry>"
    );
  }
  lines.push("</feed>", "");
  return lines.join("\n");
}

export function changelogFeedResponse(lang: Lang): Response {
  return new Response(buildChangelogAtom(lang), {
    headers: {
      "Content-Type": CHANGELOG_FEED_CONTENT_TYPE,
      "Cache-Control": CHANGELOG_FEED_CACHE_CONTROL,
      "Content-Language": lang,
    },
  });
}
