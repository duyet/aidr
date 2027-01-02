import type { FaqBlock } from "./about-faq";
import { archiveDateOfSec } from "./day-archive";
import { localizedTitle, looksVietnamese } from "./display-title";
import { DEFAULT_LANG, formatDayHeading } from "./lang";
import { absoluteSiteUrl, withLang } from "./locale-url";
import { DEFAULT_PREFS } from "./prefs";
import { publisherHost } from "./publisher-host";
import {
  type RouteIndexabilityInput,
  routeIndexability,
} from "./route-indexability";
import {
  SITE_DESCRIPTION,
  SITE_DESCRIPTION_VI,
  SITE_LOGO_URL,
  SITE_NAME,
  SITE_OG_HOME_IMAGE_URL,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_URL,
  SITE_OG_IMAGE_WIDTH,
  SITE_TITLE,
  SITE_TITLE_VI,
  SITE_URL,
  STORY_OG_CARD_WINDOW_SEC,
} from "./site";
import { storyPath } from "./slug";
import { stripPublisherByline } from "./title-byline";
import { displayTldrBullets } from "./tldr-fallback";
import { tldrAnchorStoryPaths, tldrShownCount } from "./tldr-links";
import type { FeedResponse, ItemSource, Lang } from "./types";

export type HeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string };

export interface HeadScript {
  type: string;
  children?: string;
}

export type JsonLdValue =
  string | number | boolean | null | JsonLdNode | JsonLdRef | JsonLdValue[];

export interface JsonLdNode {
  "@type": string;
  [key: string]: JsonLdValue;
}

export interface JsonLdRef {
  "@id": string;
  "@type"?: string;
}

export interface JsonLdGraph {
  "@context": typeof SCHEMA_ORG_CONTEXT;
  "@graph": JsonLdNode[];
}

export interface HeadLink {
  rel: string;
  href: string;
  type?: string;
  hrefLang?: string;
  title?: string;
}

export interface HeadTags {
  meta: HeadMeta[];
  links: HeadLink[];
  jsonLd: JsonLdNode[];
  scripts: HeadScript[];
}

const SCHEMA_ORG_CONTEXT = "https://schema.org";
const JSON_LD_MIME = "application/ld+json";

const JSON_SCRIPT_ESCAPES: Record<string, string> = {
  "&": "\\u0026",
  "<": "\\u003c",
  ">": "\\u003e",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

export function jsonLdScriptBody(graph: JsonLdGraph): string {
  return JSON.stringify(graph).replace(
    /[&<>\u2028\u2029]/g,
    (char) => JSON_SCRIPT_ESCAPES[char] ?? char
  );
}

function jsonLdScript(jsonLd: JsonLdNode[]): HeadScript[] {
  if (jsonLd.length === 0) return [];
  return [
    {
      type: JSON_LD_MIME,
      children: jsonLdScriptBody({
        "@context": SCHEMA_ORG_CONTEXT,
        "@graph": jsonLd,
      }),
    },
  ];
}

export const SITE_WEBSITE_ID = `${SITE_URL}/#website`;
export const SITE_ORGANIZATION_ID = `${SITE_URL}/#organization`;

export function schemaLang(lang: Lang): string {
  return lang === "vi" ? "vi-VN" : "en-US";
}

function isIndexable(route: RouteIndexabilityInput): boolean {
  return routeIndexability(route).robots === "index, follow";
}

function indexableGraph(
  route: RouteIndexabilityInput | undefined,
  build: () => JsonLdNode[]
): JsonLdNode[] {
  if (!route || !isIndexable(route)) return [];
  return build();
}

export function storyUrl(item: { id: string }, lang: Lang): string {
  return absoluteSiteUrl(storyPath(item), lang);
}

export function storyCardUrl(
  item: {
    id: string;
    published_at?: number | null;
    og_card_urls?: Partial<Record<Lang, string>>;
  },
  lang: Lang,
  nowSec: number = Date.now() / 1000
): string {
  const rendered = item.og_card_urls?.[lang];
  if (rendered) return rendered;
  const published = item.published_at;
  if (
    typeof published === "number" &&
    nowSec - published > STORY_OG_CARD_WINDOW_SEC
  ) {
    return SITE_OG_HOME_IMAGE_URL;
  }
  return absoluteSiteUrl(`/api/og/${item.id}.png`, lang);
}

export function storyMarkdownUrl(item: { id: string }, lang: Lang): string {
  return absoluteSiteUrl(`/api/story/${item.id.slice(0, 8)}.md`, lang);
}

export function routeRobotsMeta(target: RouteIndexabilityInput): HeadMeta {
  return {
    name: "robots",
    content: routeIndexability(target).robots,
  };
}

const SITEMAP_LINK: HeadLink = {
  rel: "sitemap",
  type: "application/xml",
  href: `${SITE_URL}/sitemap.xml`,
};

export function feedDiscoveryLink(lang: Lang): HeadLink {
  return {
    rel: "alternate",
    type: "application/rss+xml",
    title:
      lang === "vi" ? `${SITE_NAME} (Tiếng Việt)` : `${SITE_NAME} (English)`,
    href: absoluteSiteUrl("/feed.xml", lang),
  };
}

export function feedDiscoveryLinks(lang: Lang): HeadLink[] {
  return [
    feedDiscoveryLink(lang),
    feedDiscoveryLink(lang === "vi" ? "en" : "vi"),
  ];
}

export const META_DESCRIPTION_MAX = 200;

export function metaDescription(text: string): string {
  return clipAtWord(text, META_DESCRIPTION_MAX);
}

/** One line of at most `max` characters, ended with `…` after a whole word when cut. */
export function clipAtWord(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = graphemeSafePrefix(line, max - 1);
  const space = cut.lastIndexOf(" ");
  const clipped =
    space > max / 2 ? cut.slice(0, space) : cut.replace(/&#?[A-Za-z0-9]*$/, "");
  return `${clipped.replace(/[\s,;:.]+$/, "")}…`;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function graphemeSafePrefix(text: string, max: number): string {
  let end = 0;
  for (const { index, segment } of graphemes.segment(text)) {
    if (index + segment.length > max) break;
    end = index + segment.length;
  }
  return text.slice(0, end);
}

function shareTags(opts: {
  title: string;
  description: string;
  url: string;
  type: "website" | "article";
  imageUrl?: string | null;
  lang?: Lang;
  siteOgDimensions?: boolean;
}): HeadMeta[] {
  const twitterCard = opts.imageUrl ? "summary_large_image" : "summary";
  const description = metaDescription(opts.description);
  const meta: HeadMeta[] = [
    { title: opts.title },
    { name: "description", content: description },
    { property: "og:type", content: opts.type },
    { property: "og:site_name", content: SITE_NAME },
    { property: "og:title", content: opts.title },
    { property: "og:description", content: description },
    { property: "og:url", content: opts.url },
    { name: "twitter:card", content: twitterCard },
    { name: "twitter:title", content: opts.title },
    { name: "twitter:description", content: description },
  ];
  if (opts.lang) {
    meta.push(
      {
        property: "og:locale",
        content: opts.lang === "vi" ? "vi_VN" : "en_US",
      },
      {
        property: "og:locale:alternate",
        content: opts.lang === "vi" ? "en_US" : "vi_VN",
      }
    );
  }
  if (opts.imageUrl) {
    meta.push({ property: "og:image", content: opts.imageUrl });
    meta.push({ name: "twitter:image", content: opts.imageUrl });
    if (opts.siteOgDimensions) {
      meta.push({
        property: "og:image:width",
        content: String(SITE_OG_IMAGE_WIDTH),
      });
      meta.push({
        property: "og:image:height",
        content: String(SITE_OG_IMAGE_HEIGHT),
      });
    }
  }
  return meta;
}

export function canonicalUrl(path: string): string {
  if (path === "/" || path === "") return `${SITE_URL}/`;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function localizedHeadLinks(path: string, lang: Lang): HeadLink[] {
  return [
    { rel: "canonical", href: canonicalUrl(withLang(path, lang)) },
    {
      rel: "alternate",
      hrefLang: "vi",
      href: canonicalUrl(withLang(path, "vi")),
    },
    {
      rel: "alternate",
      hrefLang: "en",
      href: canonicalUrl(withLang(path, "en")),
    },
    {
      rel: "alternate",
      hrefLang: "x-default",
      href: canonicalUrl(withLang(path, DEFAULT_LANG)),
    },
  ];
}

const BRAND_ALTERNATE_NAMES = [
  "AI News",
  "AIDR",
  "AIDR Today",
  "AI;DR Today",
  "aidr.today",
] as const;

function siteOrganization(): JsonLdNode {
  return {
    "@type": "Organization",
    "@id": SITE_ORGANIZATION_ID,
    name: SITE_NAME,
    alternateName: [...BRAND_ALTERNATE_NAMES],
    url: canonicalUrl("/"),
    logo: {
      "@type": "ImageObject",
      url: SITE_LOGO_URL,
    },
  };
}

function breadcrumbNode(
  id: string,
  items: { name: string; item: string }[]
): JsonLdNode {
  return {
    "@type": "BreadcrumbList",
    "@id": id,
    itemListElement: items.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: crumb.item,
    })),
  };
}

/** When a page's content first and last changed, in epoch seconds. */
export interface PageDates {
  published?: number | null;
  modified?: number | null;
}

function schemaDates(dates: PageDates | undefined): {
  datePublished?: string;
  dateModified?: string;
} {
  const datePublished = isoFromEpochSeconds(dates?.published);
  const dateModified = isoFromEpochSeconds(dates?.modified);
  return {
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
  };
}

function staticPageGraph(opts: {
  url: string;
  title: string;
  description: string;
  lang?: Lang;
  dates?: PageDates;
}): JsonLdNode[] {
  const home = opts.lang ? absoluteSiteUrl("/", opts.lang) : canonicalUrl("/");
  return [
    {
      "@type": "WebPage",
      "@id": opts.url,
      url: opts.url,
      name: opts.title,
      description: opts.description,
      inLanguage: schemaLang(opts.lang ?? "en"),
      ...schemaDates(opts.dates),
      isPartOf: { "@type": "WebSite", "@id": SITE_WEBSITE_ID },
      breadcrumb: { "@id": `${opts.url}#breadcrumb` },
    },
    breadcrumbNode(`${opts.url}#breadcrumb`, [
      { name: opts.lang === "vi" ? "Trang chủ" : "Home", item: home },
      { name: opts.title, item: opts.url },
    ]),
  ];
}

function faqNode(url: string, block: FaqBlock): JsonLdNode {
  return {
    "@type": "FAQPage",
    "@id": `${url}#faq-${block.lang}`,
    url: `${url}#faq-${block.lang}`,
    name: block.title,
    inLanguage: schemaLang(block.lang),
    isPartOf: { "@type": "WebPage", "@id": url },
    mainEntity: block.entries.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}

function siteBreadcrumbItem(lang: Lang): { name: string; item: string } {
  return { name: SITE_NAME, item: absoluteSiteUrl("/", lang) };
}

function homepageGraph(opts: {
  lang: Lang;
  url: string;
  title: string;
  description: string;
  feed: FeedResponse | null | undefined;
}): JsonLdNode[] {
  const bullets = displayTldrBullets(opts.feed?.tldr ?? null, opts.lang);
  const shown = bullets.slice(
    0,
    tldrShownCount(bullets.length, DEFAULT_PREFS.tldrCount)
  );
  const paths = tldrAnchorStoryPaths(shown, opts.lang);
  const itemList =
    paths.length > 0
      ? [
          {
            "@type": "ItemList" as const,
            "@id": `${opts.url}#itemlist`,
            numberOfItems: paths.length,
            itemListElement: paths.map((path, index) => ({
              "@type": "ListItem" as const,
              position: index + 1,
              url: `${SITE_URL}${path}`,
              name: shown[index]?.text?.trim() ?? "",
            })),
          },
        ]
      : [];
  return [
    {
      "@type": "WebSite",
      "@id": SITE_WEBSITE_ID,
      url: opts.url,
      name: SITE_NAME,
      alternateName: [...BRAND_ALTERNATE_NAMES],
      description: opts.description,
      inLanguage: schemaLang(opts.lang),
      publisher: { "@type": "Organization", "@id": SITE_ORGANIZATION_ID },
    },
    siteOrganization(),
    {
      "@type": "WebPage",
      "@id": opts.url,
      url: opts.url,
      name: opts.title,
      description: opts.description,
      inLanguage: schemaLang(opts.lang),
      // Not `updatedAt`: that is the time of the request.
      ...schemaDates({ modified: opts.feed?.lastFetchedAt }),
      isPartOf: { "@type": "WebSite", "@id": SITE_WEBSITE_ID },
      breadcrumb: { "@id": `${opts.url}#breadcrumb` },
    },
    breadcrumbNode(`${opts.url}#breadcrumb`, [siteBreadcrumbItem(opts.lang)]),
    ...itemList,
  ];
}

function storyPublisher(
  sources: ItemSource[] | null | undefined,
  articleUrl: string | null | undefined
): JsonLdNode | null {
  const host = (url: string | null | undefined): string | null => {
    const safe = safeExternalUrl(url);
    if (!safe) return null;
    return publisherHost(safe);
  };
  const ordered = [
    ...(sources ?? []).filter((source) => source.kind === "source"),
    ...(sources ?? []).filter(
      (source) => source.kind !== "source" && source.kind !== "discussion"
    ),
  ];
  for (const source of ordered) {
    const name = host(source.url);
    if (name) return { "@type": "Organization", name, url: `https://${name}` };
  }
  const fallbackHost = host(articleUrl);
  return fallbackHost
    ? {
        "@type": "Organization",
        name: fallbackHost,
        url: `https://${fallbackHost}`,
      }
    : null;
}

function safeExternalUrl(value: string | null | undefined): string | null {
  const clean = value?.trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.hostname ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function isoFromEpochSeconds(
  seconds: number | null | undefined
): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function storyDates(item: {
  published_at?: number | null;
  sources?: ItemSource[] | null;
}): { datePublished?: string; dateModified?: string } {
  const publishedAt = isoFromEpochSeconds(item.published_at);
  const latestSource = (item.sources ?? []).reduce<number | null>(
    (max, source) => {
      const iso = isoFromEpochSeconds(source.posted_at);
      if (!iso) return max;
      const time = Date.parse(iso);
      return max === null || time > max ? time : max;
    },
    null
  );
  if (publishedAt === null && latestSource === null) return {};
  if (publishedAt === null) {
    return { dateModified: new Date(latestSource!).toISOString() };
  }
  const publishedTime = Date.parse(publishedAt);
  const modifiedTime =
    latestSource === null
      ? publishedTime
      : Math.max(publishedTime, latestSource);
  return {
    datePublished: publishedAt,
    dateModified: new Date(modifiedTime).toISOString(),
  };
}

export function pageHead(opts: {
  path: string;
  title: string;
  description?: string;
  imageUrl?: string;
  lang?: Lang;
  route?: RouteIndexabilityInput;
  faq?: readonly FaqBlock[];
  dates?: PageDates;
}): HeadTags {
  const url = canonicalUrl(opts.path);
  const description = opts.description ?? SITE_DESCRIPTION;
  const graph = indexableGraph(opts.route, () => [
    ...staticPageGraph({
      url,
      title: opts.title,
      description,
      lang: opts.lang,
      dates: opts.dates,
    }),
    ...(opts.faq ?? []).map((block) => faqNode(url, block)),
  ]);
  return {
    meta: shareTags({
      title: opts.title,
      description,
      url,
      type: "website",
      imageUrl: opts.imageUrl ?? SITE_OG_IMAGE_URL,
      lang: opts.lang,
      siteOgDimensions: true,
    }),
    links: [
      { rel: "canonical", href: url },
      ...feedDiscoveryLinks(opts.lang ?? "en"),
      SITEMAP_LINK,
    ],
    jsonLd: graph,
    scripts: jsonLdScript(graph),
  };
}

export function localizedPageHead(
  opts: Parameters<typeof pageHead>[0] & { lang: Lang }
): HeadTags {
  const head = pageHead({
    ...opts,
    path: withLang(opts.path, opts.lang),
  });
  return {
    ...head,
    links: [
      ...localizedHeadLinks(opts.path, opts.lang),
      ...feedDiscoveryLinks(opts.lang),
      SITEMAP_LINK,
    ],
  };
}

export function homepageHead(
  lang: Lang = "vi",
  opts: {
    feed?: FeedResponse | null;
    route?: RouteIndexabilityInput;
  } = {}
): HeadTags {
  const url = absoluteSiteUrl("/", lang);
  const title = lang === "vi" ? SITE_TITLE_VI : SITE_TITLE;
  const description = lang === "vi" ? SITE_DESCRIPTION_VI : SITE_DESCRIPTION;
  const graph = indexableGraph(opts.route, () =>
    homepageGraph({ lang, url, title, description, feed: opts.feed })
  );
  return {
    meta: shareTags({
      title,
      description,
      url,
      type: "website",
      imageUrl: SITE_OG_HOME_IMAGE_URL,
      lang,
      siteOgDimensions: true,
    }),
    links: [
      ...localizedHeadLinks("/", lang),
      ...feedDiscoveryLinks(lang),
      SITEMAP_LINK,
    ],
    jsonLd: graph,
    scripts: jsonLdScript(graph),
  };
}

/**
 * What a story without a summary says about itself: its title, outlet, day and
 * category, all in `lang`. A Vietnamese title stays out of an English line.
 */
function storyFallbackDescription(
  item: {
    url?: string | null;
    category: string | null;
    published_at?: number | null;
  },
  title: string,
  lang: Lang
): string {
  const vi = lang === "vi";
  const host = publisherHost(safeExternalUrl(item.url));
  const date =
    typeof item.published_at === "number"
      ? archiveDateOfSec(item.published_at)
      : null;
  const day = date ? formatDayHeading(date, lang) : null;
  const origin = [host, day].filter(Boolean).join(", ");
  const category = item.category?.trim();
  const headline = vi || !looksVietnamese(title) ? title.trim() : "";
  return [
    headline && (/[.!?…]$/.test(headline) ? headline : `${headline}.`),
    origin && `${vi ? "Nguồn" : "Source"}: ${origin}.`,
    category && `${vi ? "Chuyên mục" : "Category"}: ${category}.`,
    vi
      ? "Xem trên AI;DR, có link đến bài gốc."
      : "On AI;DR, with a link to the original post.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function articleHead(
  item: {
    id: string;
    title: string;
    title_vi?: string | null;
    source_lang: Lang;
    summary: string | null;
    summary_vi?: string | null;
    image_url: string | null;
    category: string | null;
    url?: string | null;
    published_at?: number | null;
    sources?: ItemSource[] | null;
    og_card_urls?: Partial<Record<Lang, string>>;
    card_headlines?: Partial<Record<Lang, string>>;
  },
  lang: Lang = "vi",
  opts: { route?: RouteIndexabilityInput } = {}
): HeadTags {
  const url = storyUrl(item, lang);
  const headline = localizedTitle(
    {
      title: item.title,
      title_vi: item.title_vi ?? null,
      source_lang: item.source_lang,
    },
    lang
  );
  // Search shows the short card headline, else the title without its byline.
  // The page heading and the feed keep the full title.
  const shortTitle =
    item.card_headlines?.[lang]?.trim() ||
    stripPublisherByline(
      headline.text,
      [...(item.sources ?? []).map((source) => source.url), item.url].flatMap(
        (url) => {
          const safe = safeExternalUrl(url);
          const host = safe ? publisherHost(safe) : null;
          return host ? [host] : [];
        }
      )
    );
  const title = `${shortTitle} | ${SITE_NAME}`;
  const summaryVi = lang === "vi" ? (item.summary_vi?.trim() ?? "") : "";
  const summary = summaryVi || (item.summary?.trim() ?? "");
  const description =
    summary ||
    storyFallbackDescription(
      item,
      headline.text,
      headline.fallbackFromEnglish ? "en" : lang
    );
  const publisher = storyPublisher(item.sources, item.url);
  const article: JsonLdNode = {
    "@type": "NewsArticle",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    headline: shortTitle,
    description,
    image: {
      "@type": "ImageObject",
      url: storyCardUrl(item, lang),
      width: SITE_OG_IMAGE_WIDTH,
      height: SITE_OG_IMAGE_HEIGHT,
    },
    inLanguage: schemaLang(headline.fallbackFromEnglish ? "en" : lang),
    isPartOf: { "@type": "WebSite", "@id": SITE_WEBSITE_ID },
    breadcrumb: { "@id": `${url}#breadcrumb` },
    ...(item.category ? { articleSection: item.category } : {}),
    ...(safeExternalUrl(item.url) && item.url !== url
      ? { isBasedOn: item.url }
      : {}),
    ...(publisher ? { publisher } : {}),
    ...storyDates(item),
  };
  const graph = indexableGraph(opts.route, () => [
    article,
    breadcrumbNode(`${url}#breadcrumb`, [
      siteBreadcrumbItem(lang),
      { name: shortTitle, item: url },
    ]),
  ]);
  return {
    meta: shareTags({
      title,
      description,
      url,
      type: "article",
      imageUrl: storyCardUrl(item, lang),
      lang,
      siteOgDimensions: true,
    }).map((tag) =>
      "property" in tag && tag.property === "og:title"
        ? { property: "og:title", content: shortTitle }
        : "name" in tag && tag.name === "twitter:title"
          ? { name: "twitter:title", content: shortTitle }
          : tag
    ),
    links: [
      ...localizedHeadLinks(storyPath(item), lang),
      {
        rel: "alternate",
        type: "text/markdown",
        title: "Markdown",
        href: storyMarkdownUrl(item, lang),
      },
      ...feedDiscoveryLinks(lang),
      SITEMAP_LINK,
    ],
    jsonLd: graph,
    scripts: jsonLdScript(graph),
  };
}

export function notFoundHead(documentTitle: string): HeadTags {
  return {
    meta: [
      { title: documentTitle },
      { name: "robots", content: "noindex, follow" },
    ],
    links: [SITEMAP_LINK],
    jsonLd: [],
    scripts: [],
  };
}
