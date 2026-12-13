/**
 * The "Model releases" feed: `model_releases` rows (one per model, written by
 * the ingest `model-releases` step) grouped into one release per family,
 * organization and day, with the stories that cover them. One loader serves
 * the `/models` page, `GET /api/models` and `/models.xml`, so the three
 * cannot disagree. ALGORITHM.md, "Model releases".
 */
import {
  type ModelBenchmark,
  type ModelKind,
  modelKind,
  parseBenchmarks,
} from "../../worker/model-releases/facts.js";
import { modelOrgLogo } from "../../worker/model-releases/logos.js";
import { archiveDateOfSec, dayBoundsSec } from "./day-archive";
import type { DbReader } from "./db";
import { localizedTitle } from "./display-title";
import { storyPath } from "./slug";
import type { Lang } from "./types";

export const MODEL_RELEASES_PATH = "/models";
export const MODEL_RELEASES_API_PATH = "/api/models";
export const MODEL_RELEASES_RSS_PATH = "/models.xml";

export const MODEL_RELEASES_DEFAULT_DAYS = 14;
/** Rows read per request; a busy fortnight is well under this. */
export const MODEL_RELEASES_ROW_LIMIT = 300;
/** Published stories read to find the ones that name a release. */
export const MODEL_STORY_CANDIDATE_LIMIT = 2000;
/** A story about a release can come out up to this long after it. */
const MODEL_STORY_LATE_SEC = 7 * 86400;
/** Stories one release lists. */
export const MODEL_RELEASE_STORY_LIMIT = 8;

export interface ModelReleaseModel {
  key: string;
  name: string;
  kind: ModelKind;
  /** Epoch seconds. */
  released_at: number;
  license: string | null;
  params: number | null;
  context_tokens: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
  task: string | null;
  weights_url: string | null;
  api_url: string | null;
  /** Results the model's card states; empty when it states none. */
  benchmarks: ModelBenchmark[];
}

export interface ModelReleaseStory {
  id: string;
  title: string;
  /** `en` when a Vietnamese reader gets the English headline. */
  title_lang: Lang;
  path: string;
  published_at: number;
}

export interface ModelRelease {
  /** `<date>:<org>/<family>`, lowercased. Stable across requests. */
  id: string;
  family: string;
  org: string;
  /**
   * Absolute https URL of a square mark of the organization: a curated lab
   * mark on our own host, else its Hugging Face avatar, else null (the app
   * draws a monogram). Never changes per request.
   */
  logo: string | null;
  /** Audience-zone (ICT) day of the earliest model, YYYY-MM-DD. */
  date: string;
  released_at: number;
  /** `open-weight` when any model in it has weights. */
  kind: ModelKind;
  /** Highest scorer importance (0-10) of its items and stories; null when none was scored. */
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

/** One model with one of its evidence items (or none), as the query returns it. */
export interface ModelReleaseRow {
  key: string;
  name: string;
  family: string;
  org: string;
  /** Stored Hugging Face avatar of `org`, when one was resolved. */
  org_avatar_url: string | null;
  released_at: number;
  weights_url: string | null;
  api_url: string | null;
  license: string | null;
  params: number | null;
  context_tokens: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
  task: string | null;
  /** JSON, as `model_releases.benchmarks` stores it. */
  benchmarks: string | null;
  item_importance: number | null;
  story_id: string | null;
  story_title: string | null;
  story_title_vi: string | null;
  story_source_lang: string | null;
  story_published_at: number | null;
  story_importance: number | null;
}

/**
 * A model's evidence item is the stored item whose url is its Hugging Face
 * or OpenRouter page. Its story is that item, or the story it was merged
 * into, when published. Rejected items add no importance.
 */
export const MODEL_RELEASES_SQL = `WITH r AS (
  SELECT * FROM model_releases
  WHERE released_at >= ? AND released_at < ?
  ORDER BY released_at DESC, key
  LIMIT ?
)
SELECT r.key, r.name, r.family, r.org, o.avatar_url AS org_avatar_url, r.released_at, r.weights_url, r.api_url,
       r.license, r.params, r.context_tokens, r.price_in_per_m, r.price_out_per_m,
       r.task, r.benchmarks,
       CASE WHEN e.status IN ('published', 'merged') THEN e.llm_importance END AS item_importance,
       s.id AS story_id, s.title AS story_title, t.title AS story_title_vi,
       s.source_lang AS story_source_lang, s.published_at AS story_published_at,
       s.llm_importance AS story_importance
FROM r
LEFT JOIN hf_org_avatars o ON o.org = lower(r.org)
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

/** Lowercased words, letters and digits split apart: `MedGemma-2` and `medgemma 2` both read ` medgemma 2 `. */
function words(text: string): string {
  const spaced = text
    .toLowerCase()
    .replace(/(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/gu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return ` ${spaced} `;
}

/**
 * Whether a story's headline names the model: its family, its own name or
 * its organization, as whole words. The merge step can fold a model's item
 * into an unrelated story (two "X by Y is trending on Hugging Face" items),
 * and a wrong link is worse than none, so the join keeps only stories that
 * name the model. A phrase with no letter (a bare number) never counts.
 */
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

/** A published story that may name a release, as `MODEL_STORY_CANDIDATES_SQL` returns it. */
export interface ModelStoryCandidate {
  id: string;
  title: string;
  title_vi: string | null;
  source_lang: string | null;
  published_at: number;
}

export const MODEL_STORY_CANDIDATES_SQL = `SELECT s.id, s.title, t.title AS title_vi, s.source_lang, s.published_at
FROM items s
LEFT JOIN translations t ON t.item_id = s.id AND t.lang = 'vi'
WHERE s.status = 'published' AND s.published_at >= ? AND s.published_at < ?
ORDER BY s.published_at DESC
LIMIT ?`;

/**
 * A pattern for a model or family name written out in a headline, or null
 * when the name is too plain to search for. The name must hold a letter and
 * a digit (`Qwen4`, `GPT-6.3 Astra`, not `Flash`), since a bare word names
 * many models. Its parts may be joined by anything short (`Qwen 4`,
 * `qwen-4`), and a longer version does not count: `Qwen4` is not in
 * "Qwen 4.5" or "Qwen4o".
 */
export function modelNamePattern(name: string): RegExp | null {
  const parts = words(name).trim().split(" ").filter(Boolean);
  const text = parts.join("");
  if (!/\p{L}/u.test(text) || !/\p{N}/u.test(text)) return null;
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${parts.join("[^\\p{L}\\p{N}]{0,3}")}(?![\\p{L}\\p{N}]|[.,]\\p{N})`,
    "iu"
  );
}

function groupId(date: string, org: string, family: string): string {
  return `${date}:${org}/${family}`.toLowerCase().replace(/\s+/g, "-");
}

/**
 * Rows to releases. Models of one family from one organization on one day
 * are one release (a family drop ships many sizes at once). Order: newest
 * day first, then the most important release of that day, then the latest,
 * then id, so equal rows always come back in the same order.
 */
export function groupModelReleases(
  rows: readonly ModelReleaseRow[],
  lang: Lang,
  candidates: readonly ModelStoryCandidate[] = []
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
        logo: modelOrgLogo(row.org, row.org_avatar_url),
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
        benchmarks: parseBenchmarks(row.benchmarks),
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
    addStoriesNamingRelease(release, candidates, lang);
  }
  return releases.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.importance ?? -1) - (a.importance ?? -1) ||
      b.released_at - a.released_at ||
      a.id.localeCompare(b.id)
  );
}

/**
 * Every other published story whose headline (EN or VI) writes out the
 * family or a model name, oldest first, after the stories the listing item
 * led to. They add no importance, so the order of releases does not move.
 */
function addStoriesNamingRelease(
  release: ModelRelease,
  candidates: readonly ModelStoryCandidate[],
  lang: Lang
): void {
  const patterns = [release.family, ...release.models.map((m) => m.name)]
    .map(modelNamePattern)
    .filter((p): p is RegExp => p !== null);
  if (patterns.length === 0) return;
  const named = candidates
    .filter(
      (c) =>
        c.published_at >= release.released_at - 86400 &&
        !release.stories.some((s) => s.id === c.id) &&
        patterns.some(
          (p) => p.test(c.title) || (c.title_vi ? p.test(c.title_vi) : false)
        )
    )
    .sort(
      (a, b) => a.published_at - b.published_at || a.id.localeCompare(b.id)
    );
  for (const c of named) {
    if (release.stories.length >= MODEL_RELEASE_STORY_LIMIT) break;
    const title = localizedTitle(
      {
        title: c.title,
        title_vi: c.title_vi,
        source_lang: c.source_lang === "vi" ? "vi" : "en",
      },
      lang
    );
    release.stories.push({
      id: c.id,
      title: title.text,
      title_lang: title.fallbackFromEnglish ? "en" : lang,
      path: storyPath({ id: c.id }, lang),
      published_at: c.published_at,
    });
  }
}

function compact(n: number, unit: number, suffix: string): string {
  const v = n / unit;
  return `${v >= 10 ? Math.round(v) : Number(v.toFixed(1))}${suffix}`;
}

/** 56823261843 is `57B`, 7615616512 is `7.6B`, 494032768 is `494M`. */
export function formatParams(n: number): string {
  return n >= 1e9 ? compact(n, 1e9, "B") : compact(n, 1e6, "M");
}

/** Binary when the API gives a power of two (131072 is `128K`), else decimal (200000 is `200K`). */
export function formatContext(n: number): string {
  const binary = n % 1024 === 0;
  const k = binary ? 1024 : 1000;
  return n >= k * k ? compact(n, k * k, "M") : compact(n, k, "K");
}

function usd(n: number): string {
  return `$${Number(n.toFixed(n < 1 ? 3 : 2))}`;
}

/** The stated specs of one model as short phrases, in the reader's language. */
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

/** `days` 1-14 and `before` (YYYY-MM-DD, an ICT day) as `/api/feed` takes them. */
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
  const stories = results?.length
    ? await db
        .prepare(MODEL_STORY_CANDIDATES_SQL)
        .bind(
          since - 86400,
          until + MODEL_STORY_LATE_SEC,
          MODEL_STORY_CANDIDATE_LIMIT
        )
        .all<ModelStoryCandidate>()
    : { results: [] };
  return {
    lang: opts.lang,
    days,
    before: opts.before ?? null,
    releases: groupModelReleases(
      results ?? [],
      opts.lang,
      stories.results ?? []
    ),
  };
}
