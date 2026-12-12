import {
  type ModelKind,
  modelKind,
} from "../../worker/model-releases/facts.js";
import { archiveDateOfSec, dayBoundsSec } from "./day-archive";
import type { DbReader } from "./db";
import { localizedTitle } from "./display-title";
import { storyPath } from "./slug";
import type { Lang } from "./types";

export const MODEL_RELEASES_PATH = "/models";
export const MODEL_RELEASES_API_PATH = "/api/models";
export const MODEL_RELEASES_RSS_PATH = "/models.xml";

export const MODEL_RELEASES_DEFAULT_DAYS = 14;
export const MODEL_RELEASES_ROW_LIMIT = 300;

export interface ModelReleaseModel {
  key: string;
  name: string;
  kind: ModelKind;
  released_at: number;
  license: string | null;
  params: number | null;
  context_tokens: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
  task: string | null;
  weights_url: string | null;
  api_url: string | null;
}

export interface ModelReleaseStory {
  id: string;
  title: string;
  title_lang: Lang;
  path: string;
  published_at: number;
}

export interface ModelRelease {
  id: string;
  family: string;
  org: string;
  date: string;
  released_at: number;
  kind: ModelKind;
  importance: number | null;
  models: ModelReleaseModel[];
  stories: ModelReleaseStory[];
}

export interface ModelReleasesResponse {
  lang: Lang;
  days: number;
  before: string | null;
  releases: ModelRelease[];
}

export interface ModelReleaseRow {
  key: string;
  name: string;
  family: string;
  org: string;
  released_at: number;
  weights_url: string | null;
  api_url: string | null;
  license: string | null;
  params: number | null;
  context_tokens: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
  task: string | null;
  item_importance: number | null;
  story_id: string | null;
  story_title: string | null;
  story_title_vi: string | null;
  story_source_lang: string | null;
  story_published_at: number | null;
  story_importance: number | null;
}

export const MODEL_RELEASES_SQL = `WITH r AS (
  SELECT * FROM model_releases
  WHERE released_at >= ? AND released_at < ?
  ORDER BY released_at DESC, key
  LIMIT ?
)
SELECT r.key, r.name, r.family, r.org, r.released_at, r.weights_url, r.api_url,
       r.license, r.params, r.context_tokens, r.price_in_per_m, r.price_out_per_m,
       r.task,
       CASE WHEN e.status IN ('published', 'merged') THEN e.llm_importance END AS item_importance,
       s.id AS story_id, s.title AS story_title, t.title AS story_title_vi,
       s.source_lang AS story_source_lang, s.published_at AS story_published_at,
       s.llm_importance AS story_importance
FROM r
LEFT JOIN items e ON e.url IN (r.weights_url, r.api_url)
LEFT JOIN items s
  ON s.id = CASE WHEN e.status = 'merged' THEN e.duplicate_of ELSE e.id END
 AND s.status = 'published'
LEFT JOIN translations t ON t.item_id = s.id AND t.lang = 'vi'
ORDER BY r.released_at DESC, r.key`;

function maxOrNull(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

function words(text: string): string {
  const spaced = text
    .toLowerCase()
    .replace(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/gu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return ` ${spaced} `;
}

export function storyNamesModel(
  row: Pick<
    ModelReleaseRow,
    "name" | "family" | "org" | "story_title" | "story_title_vi"
  >
): boolean {
  const titles = [row.story_title, row.story_title_vi]
    .filter((t): t is string => Boolean(t))
    .map(words);
  return [row.family, row.name, row.org]
    .map(words)
    .filter((phrase) => /\p{L}/u.test(phrase))
    .some((phrase) => titles.some((title) => title.includes(phrase)));
}

function groupId(date: string, org: string, family: string): string {
  return `${date}:${org}/${family}`.toLowerCase().replace(/\s+/g, "-");
}

export function groupModelReleases(
  rows: readonly ModelReleaseRow[],
  lang: Lang
): ModelRelease[] {
  const groups = new Map<string, ModelRelease>();
  const storyImportance = new Map<string, number | null>();
  for (const row of rows) {
    const date = archiveDateOfSec(row.released_at);
    if (!date) continue;
    const id = groupId(date, row.org, row.family);
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        family: row.family,
        org: row.org,
        date,
        released_at: row.released_at,
        kind: "api",
        importance: null,
        models: [],
        stories: [],
      };
      groups.set(id, group);
    }
    if (!group.models.some((m) => m.key === row.key)) {
      group.models.push({
        key: row.key,
        name: row.name,
        kind: modelKind(row.weights_url),
        released_at: row.released_at,
        license: row.license,
        params: row.params,
        context_tokens: row.context_tokens,
        price_in_per_m: row.price_in_per_m,
        price_out_per_m: row.price_out_per_m,
        task: row.task,
        weights_url: row.weights_url,
        api_url: row.api_url,
      });
    }
    group.released_at = Math.min(group.released_at, row.released_at);
    if (row.weights_url) group.kind = "open-weight";
    const linked =
      Boolean(row.story_id && row.story_title) && storyNamesModel(row);
    group.importance = maxOrNull(
      group.importance,
      maxOrNull(row.item_importance, linked ? row.story_importance : null)
    );
    if (
      linked &&
      row.story_id &&
      row.story_title &&
      !group.stories.some((s) => s.id === row.story_id)
    ) {
      const title = localizedTitle(
        {
          title: row.story_title,
          title_vi: row.story_title_vi,
          source_lang: row.story_source_lang === "vi" ? "vi" : "en",
        },
        lang
      );
      group.stories.push({
        id: row.story_id,
        title: title.text,
        title_lang: title.fallbackFromEnglish ? "en" : lang,
        path: storyPath({ id: row.story_id }, lang),
        published_at: row.story_published_at ?? row.released_at,
      });
      storyImportance.set(row.story_id, row.story_importance);
    }
  }
  const releases = [...groups.values()];
  for (const release of releases) {
    release.models.sort(
      (a, b) => a.released_at - b.released_at || a.name.localeCompare(b.name)
    );
    release.stories.sort(
      (a, b) =>
        (storyImportance.get(b.id) ?? -1) - (storyImportance.get(a.id) ?? -1) ||
        a.published_at - b.published_at
    );
  }
  return releases.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.importance ?? -1) - (a.importance ?? -1) ||
      b.released_at - a.released_at ||
      a.id.localeCompare(b.id)
  );
}

function compact(n: number, unit: number, suffix: string): string {
  const v = n / unit;
  return `${v >= 10 ? Math.round(v) : Number(v.toFixed(1))}${suffix}`;
}

export function formatParams(n: number): string {
  return n >= 1e9 ? compact(n, 1e9, "B") : compact(n, 1e6, "M");
}

export function formatContext(n: number): string {
  const binary = n % 1024 === 0;
  const k = binary ? 1024 : 1000;
  return n >= k * k ? compact(n, k * k, "M") : compact(n, k, "K");
}

function usd(n: number): string {
  return `$${Number(n.toFixed(n < 1 ? 3 : 2))}`;
}

export function modelSpecs(model: ModelReleaseModel, lang: Lang): string[] {
  const vi = lang === "vi";
  const specs: string[] = [];
  if (model.params !== null) {
    specs.push(`${formatParams(model.params)} ${vi ? "tham số" : "params"}`);
  }
  if (model.context_tokens !== null) {
    specs.push(
      `${formatContext(model.context_tokens)} ${vi ? "ngữ cảnh" : "context"}`
    );
  }
  if (model.price_in_per_m !== null && model.price_out_per_m !== null) {
    specs.push(
      vi
        ? `${usd(model.price_in_per_m)} vào / ${usd(model.price_out_per_m)} ra mỗi 1 triệu token`
        : `${usd(model.price_in_per_m)} in / ${usd(model.price_out_per_m)} out per 1M tokens`
    );
  }
  if (model.license) specs.push(model.license);
  return specs;
}

export async function getModelReleases(
  db: DbReader,
  opts: { lang: Lang; days?: number; before?: string; nowMs?: number }
): Promise<ModelReleasesResponse> {
  const days = opts.days ?? MODEL_RELEASES_DEFAULT_DAYS;
  const until = opts.before
    ? dayBoundsSec(opts.before).start
    : Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const since = until - days * 86400;
  const { results } = await db
    .prepare(MODEL_RELEASES_SQL)
    .bind(since, until, MODEL_RELEASES_ROW_LIMIT)
    .all<ModelReleaseRow>();
  return {
    lang: opts.lang,
    days,
    before: opts.before ?? null,
    releases: groupModelReleases(results ?? [], opts.lang),
  };
}
