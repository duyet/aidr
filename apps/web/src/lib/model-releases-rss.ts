/**
 * `/models.xml`: the Model releases feed as RSS 2.0, one `<item>` per
 * release. Same locale gate, window and cache rules as `/feed.xml`, and the
 * same loader as `/api/models` and the `/models` page.
 */
import { readSession } from "./db";
import { feedDaysAndBefore } from "./feed-queries";
import { apiErrorResponse, resolveApiRequestLocale } from "./locale-response";
import { localeCacheControl } from "./locale-url";
import {
  getModelReleases,
  MODEL_RELEASES_PATH,
  MODEL_RELEASES_RSS_PATH,
  type ModelRelease,
  type ModelReleasesResponse,
  modelSpecs,
} from "./model-releases";
import {
  ATOM_NAMESPACE,
  RSS_CACHE_CONTROL,
  RSS_CONTENT_TYPE,
  RSS_MAX_BYTES,
  rfc822Date,
} from "./rss";
import { SITE_URL } from "./site";
import { escapeXml } from "./sitemap";
import type { Lang } from "./types";

export const MODELS_RSS_ITEM_LIMIT = 100;
const DESCRIPTION_MAX = 1_000;

export function modelReleaseTitle(release: ModelRelease, lang: Lang): string {
  const n = release.models.length;
  const open = release.kind === "open-weight";
  if (lang === "vi") {
    return `${release.family} của ${release.org}: ${n} model, ${open ? "trọng số mở" : "qua API"}`;
  }
  return `${release.family} by ${release.org}: ${n} model${n === 1 ? "" : "s"}, ${open ? "open weights" : "API"}`;
}

/** The story about it on aidr when there is one, else the model's own page. */
export function modelReleaseLink(release: ModelRelease): string {
  const story = release.stories[0];
  if (story) return `${SITE_URL}${story.path}`;
  const model = release.models[0];
  return (
    model?.weights_url ?? model?.api_url ?? `${SITE_URL}${MODEL_RELEASES_PATH}`
  );
}

function description(release: ModelRelease, lang: Lang): string {
  const text = release.models
    .map((model) => {
      const specs = modelSpecs(model, lang);
      return specs.length ? `${model.name}: ${specs.join(", ")}` : model.name;
    })
    .join(". ");
  return text.length <= DESCRIPTION_MAX
    ? text
    : `${text.slice(0, DESCRIPTION_MAX - 1)}…`;
}

function itemXml(release: ModelRelease, lang: Lang): string {
  return [
    "  <item>",
    `    <title>${escapeXml(modelReleaseTitle(release, lang))}</title>`,
    `    <link>${escapeXml(modelReleaseLink(release))}</link>`,
    `    <guid isPermaLink="false">aidr-model-release:${escapeXml(release.id)}</guid>`,
    `    <pubDate>${rfc822Date(release.released_at)}</pubDate>`,
    `    <description>${escapeXml(description(release, lang))}</description>`,
    `    <category>${release.kind}</category>`,
    "  </item>",
    "",
  ].join("\n");
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Releases in feed order while the document stays under `RSS_MAX_BYTES`. */
export function buildModelsRssXml(
  feed: ModelReleasesResponse,
  lang: Lang,
  nowMs = Date.now()
): string {
  const self = `${SITE_URL}${MODEL_RELEASES_RSS_PATH}?lang=${lang}`;
  const head = `${[
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<rss version="2.0" xmlns:atom="${ATOM_NAMESPACE}">`,
    "<channel>",
    `    <title>${lang === "vi" ? "AI;DR: Model mới" : "AI;DR: Model releases"}</title>`,
    `    <link>${escapeXml(`${SITE_URL}${MODEL_RELEASES_PATH}?lang=${lang}`)}</link>`,
    `    <description>${
      lang === "vi"
        ? "Model AI mới phát hành, theo Hugging Face và OpenRouter."
        : "New AI models as Hugging Face and OpenRouter list them."
    }</description>`,
    `    <language>${lang}</language>`,
    `    <atom:link rel="self" type="${RSS_CONTENT_TYPE}" href="${escapeXml(self)}" />`,
    `    <lastBuildDate>${rfc822Date(nowMs)}</lastBuildDate>`,
  ].join("\n")}\n`;
  const tail = "</channel>\n</rss>\n";
  let budget = RSS_MAX_BYTES - bytes(head) - bytes(tail);
  let body = "";
  for (const release of feed.releases.slice(0, MODELS_RSS_ITEM_LIMIT)) {
    const xml = itemXml(release, lang);
    const size = bytes(xml);
    if (size > budget) break;
    body += xml;
    budget -= size;
  }
  return `${head}${body}${tail}`;
}

export async function handleModelsXmlRequest(
  request: Request,
  db: D1Database | undefined
): Promise<Response> {
  const locale = resolveApiRequestLocale(request);
  if (!locale.ok) return locale.response;
  const lang = locale.locale.lang;
  if (!db) {
    return apiErrorResponse(503, {
      error: "database_unavailable",
      message: "The model releases database is unavailable.",
      message_vi: "Cơ sở dữ liệu model mới không khả dụng.",
    });
  }
  const url = new URL(request.url);
  const { days, before } = feedDaysAndBefore(url.searchParams);
  try {
    const feed = await getModelReleases(readSession(db), {
      lang,
      days,
      before,
    });
    const policy = localeCacheControl(url.search, RSS_CACHE_CONTROL);
    return new Response(buildModelsRssXml(feed, lang), {
      status: 200,
      headers: {
        "content-type": RSS_CONTENT_TYPE,
        "cache-control": policy.cacheControl,
        "content-language": lang,
        ...(policy.vary ? { Vary: policy.vary } : {}),
        "x-robots-tag": "index, follow",
      },
    });
  } catch (error) {
    console.error("models.xml failed:", error);
    return apiErrorResponse(500, {
      error: "query_failed",
      message: "The model releases query failed.",
      message_vi: "Không thể truy vấn danh sách model mới.",
    });
  }
}
