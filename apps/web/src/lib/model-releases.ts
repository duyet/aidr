/**
 * The "Model releases" feed: `model_releases` rows (one per model, written by
 * the ingest `model-releases` step) grouped into one release per family,
 * organization and day, with the stories that cover them. One loader serves
 * the `/models` page, `GET /api/models` and `/models.xml`, so the three
 * cannot disagree. ALGORITHM.md, "Model releases".
 */

import { sortScores } from "../../worker/model-benchmarks/chart.js";
import {
  type LegacyBenchmark,
  legacyBenchmarks,
} from "../../worker/model-benchmarks/legacy.js";
import {
  type BenchmarkScore,
  benchmarkDef,
} from "../../worker/model-benchmarks/registry.js";
import { anyRouterUrl } from "../../worker/model-releases/anyrouter-url.js";
import { MODEL_HISTORY_CREDIT } from "../../worker/model-releases/epoch.js";
import {
  MODEL_TASK_KINDS,
  type ModelKind,
  type ModelTaskKind,
  modelFamily,
  modelKind,
  modelTaskKind,
  preferredModelName,
  stripSettingSuffix,
  TASK_KIND_SQL,
} from "../../worker/model-releases/facts.js";
import { labId, modelIdentity } from "../../worker/model-releases/lines.js";
import { LAB_NAMES, modelOrgLogo } from "../../worker/model-releases/logos.js";
import { archiveDateOfSec, dayBoundsSec } from "./day-archive";
import type { DbReader } from "./db";
import { localizedTitle } from "./display-title";
import { labColor } from "./lab-colors";
import {
  type BenchmarkCatalog,
  benchmarkCatalog,
  loadScores,
} from "./model-benchmarks";
import { storyPath } from "./slug";
import type { Lang } from "./types";

export const MODEL_RELEASES_PATH = "/models";
export const MODEL_RELEASES_API_PATH = "/api/models";
export const MODEL_RELEASES_RSS_PATH = "/models.xml";

export const MODEL_RELEASES_DEFAULT_DAYS = 14;
/** Releases per page of the history (`before` cursor). */
export const MODEL_RELEASES_PAGE_LIMIT = 50;
export const MODEL_RELEASES_PAGE_MAX = 100;
/** Model rows read per page; a page ends on the last whole day among them. */
export const MODEL_RELEASES_PAGE_ROW_LIMIT = 400;

export const MODEL_RELEASE_FILTERS = ["all", "upstream", "flagship"] as const;
/** `upstream`: original releases by the lab that trained them.
 *  `flagship`: a lab's top line (worker/model-releases/lines.ts). */
export type ModelReleaseFilter = (typeof MODEL_RELEASE_FILTERS)[number];

export function parseModelReleaseFilter(
  raw: string | null | undefined
): ModelReleaseFilter {
  return MODEL_RELEASE_FILTERS.find((f) => f === raw) ?? "all";
}
export const MODEL_RELEASE_WEIGHTS = ["open", "closed"] as const;
export type ModelReleaseWeights = (typeof MODEL_RELEASE_WEIGHTS)[number];

/** Filters of the Models listing beyond `filter`, as a client sends them. */
export interface ModelReleaseCriteria {
  /** Lab keys (`labId`: `openai`, `google`, `zai`). Several labs are OR. */
  labs: string[];
  weights: ModelReleaseWeights | null;
  /** Context window bounds in tokens. */
  ctx_min: number | null;
  ctx_max: number | null;
  /** Parameter bounds in billions. */
  params_min: number | null;
  params_max: number | null;
  /** Modality badge (`llm`, `tts`, …). Null is no kind filter. */
  task_kind: ModelTaskKind | null;
}

export const NO_CRITERIA: ModelReleaseCriteria = {
  labs: [],
  weights: null,
  ctx_min: null,
  ctx_max: null,
  params_min: null,
  params_max: null,
  task_kind: null,
};

/**
 * The context window bands of the filter, as the app's `ModelFilter.Context`:
 * the smallest window a model must state, sent as `ctx_min`.
 */
export const MODEL_CONTEXT_BANDS = {
  "128k": 128_000,
  "200k": 200_000,
  "1m": 1_000_000,
} as const;
export type ModelContextBand = keyof typeof MODEL_CONTEXT_BANDS;

/** Fewer models than this state a context window: the filter is left out, as in the app. */
export const MIN_KNOWN_CONTEXT = 20;

export function parseContextBand(
  raw: string | null | undefined
): ModelContextBand | undefined {
  return (Object.keys(MODEL_CONTEXT_BANDS) as ModelContextBand[]).find(
    (band) => band === raw
  );
}

/** Most lab keys one request filters on. */
export const MODEL_RELEASE_LABS_MAX = 30;

function bound(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * `labs` (comma separated lab keys), `weights` (`open` or `closed`),
 * `ctx_min`, `ctx_max` (tokens), `params_min`, `params_max` (billions). A
 * value that does not parse is dropped, like an unknown `filter`.
 */
export function parseModelReleaseCriteria(
  params: URLSearchParams
): ModelReleaseCriteria {
  const labs = [
    ...new Set(
      (params.get("labs") ?? "")
        .split(",")
        .map((key) => key.trim().toLowerCase())
        .filter((key) => /^[a-z0-9]+$/.test(key))
    ),
  ].slice(0, MODEL_RELEASE_LABS_MAX);
  const weights = params.get("weights");
  const kind = params.get("kind");
  return {
    labs,
    weights: MODEL_RELEASE_WEIGHTS.find((w) => w === weights) ?? null,
    ctx_min: bound(params.get("ctx_min")),
    ctx_max: bound(params.get("ctx_max")),
    params_min: bound(params.get("params_min")),
    params_max: bound(params.get("params_max")),
    task_kind: MODEL_TASK_KINDS.find((k) => k === kind) ?? null,
  };
}

/** What the facets of the filter sheet say about one numeric spec. */
export interface ModelReleaseSpecFacet {
  /** Models that state the spec. A range filter leaves out the rest. */
  known: number;
  min: number | null;
  max: number | null;
}

export interface ModelReleaseFacets {
  /** Models per lab over the whole history, most first. */
  labs: { key: string; name: string; count: number; logo: string | null }[];
  weights: { open: number; closed: number };
  /** In billions of parameters. */
  params: ModelReleaseSpecFacet;
  /** In tokens. */
  context: ModelReleaseSpecFacet;
}

/** Rows read per request; a busy fortnight is well under this. */
export const MODEL_RELEASES_ROW_LIMIT = 300;
/** Published stories read to find the ones that name a release. */
export const MODEL_STORY_CANDIDATE_LIMIT = 2000;
/** A story about a release can come out up to this long after it. */
export const MODEL_STORY_LATE_SEC = 7 * 86400;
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
  /** The lab's announcement or paper, from the history source. */
  source_url: string | null;
  /** The lab's own release post, found at ingest; null when none was found. */
  announcement_url: string | null;
  /**
   * The announcement page's `og:image`, stored at ingest. Null when the
   * announcement is missing, the page had no image, or the fetch failed.
   * Never a story thumbnail.
   */
  announcement_image_url: string | null;
  /** The listing's own description. Null when no listing stated one. */
  description: string | null;
  /** A reasoning level the listing stated. Null when it stated none. */
  reasoning: string | null;
  /**
   * One stored X post that names this model, linked on x.com. Null when no
   * stored post does. Not a CDN URL.
   */
  x_post_url: string | null;
  /** The model's page on anyrouter.dev; null when AnyRouter does not list it. */
  anyrouter_url: string | null;
  /**
   * Every score the model has, from every source, in registry order. Empty
   * when no source states one. `/api/models`'s `benchmark_defs` says what
   * each benchmark is.
   */
  scores: BenchmarkScore[];
  /**
   * The old `[{dataset, metric, value}]` field the iOS builds in users' hands
   * decode, derived from `scores` by `legacyBenchmarks`. Delete it once no
   * shipped build reads it.
   */
  benchmarks: LegacyBenchmark[];
  /**
   * Other models of this family and organization that are not on this page,
   * newest first, at most three. Omitted when there are none. The page's own
   * releases already carry the ones it lists.
   */
  related?: RelatedModel[];
}

/** A model of the same family, with the scores and prices a compare chart needs. */
export interface RelatedModel {
  key: string;
  name: string;
  org: string;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
  scores: BenchmarkScore[];
}

export interface ModelReleaseStory {
  id: string;
  title: string;
  /** `en` when a Vietnamese reader gets the English headline. */
  title_lang: Lang;
  path: string;
  published_at: number;
  /** The story's own image (`items.image_url`); null when it has none. Clients show a thumbnail only when set. */
  image_url: string | null;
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
  /**
   * The modality the stored task states, when every model that states one
   * agrees. Null when task is empty, unknown, or the models disagree.
   */
  task_kind: ModelTaskKind | null;
  /** Every model in it is an original release of the lab that trained it. */
  upstream: boolean;
  /** A model in it is the lab's top line. */
  flagship: boolean;
  /** The lab's chart colour, light and dark. The same colour on every chart. */
  accent_light: string;
  accent_dark: string;
  /** Highest scorer importance (0-10) of its items and stories; null when none was scored. */
  importance: number | null;
  models: ModelReleaseModel[];
  stories: ModelReleaseStory[];
}

export interface ModelReleasesResponse extends BenchmarkCatalog {
  lang: Lang;
  /** The window in days when one was asked for; null for a history page. */
  days: number | null;
  before: string | null;
  filter: ModelReleaseFilter;
  /** The criteria that were applied, after dropping invalid values. */
  criteria: ModelReleaseCriteria;
  /** For the filter sheet. Only on the first page of the history, else null. */
  facets: ModelReleaseFacets | null;
  /** The `before` of the next, older page; null when there is none. */
  next_before: string | null;
  credit: typeof MODEL_HISTORY_CREDIT;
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
  source_url: string | null;
  announcement_url: string | null;
  announcement_image_url: string | null;
  description: string | null;
  reasoning: string | null;
  /** The id AnyRouter's catalog lists the model under, matched at ingest. */
  anyrouter_id: string | null;
  open_weights: number | null;
  base_model: string | null;
  flagship: number;
  item_importance: number | null;
  story_id: string | null;
  story_title: string | null;
  story_title_vi: string | null;
  story_source_lang: string | null;
  story_published_at: number | null;
  story_importance: number | null;
  story_image_url: string | null;
}

/**
 * A model's evidence item is the stored item whose url is its Hugging Face
 * or OpenRouter page. Its story is that item, or the story it was merged
 * into, when published. Rejected items add no importance.
 */
const FILTER_SQL: Record<ModelReleaseFilter, string> = {
  all: "",
  upstream: " AND base_model IS NULL",
  flagship: " AND flagship = 1",
};

/** Same test as `modelKind`, so the filter agrees with the `kind` a reader sees. */
const WEIGHTS_SQL: Record<ModelReleaseWeights, string> = {
  open: " AND (weights_url IS NOT NULL OR open_weights = 1)",
  closed: " AND weights_url IS NULL AND COALESCE(open_weights, 0) != 1",
};

/**
 * The WHERE terms of `criteria`, in the order `criteriaBinds` binds them. A
 * range matches only a model that states the spec: NULL fails `>=` and `<=`.
 */
function criteriaSql(c: ModelReleaseCriteria): string {
  return [
    c.labs.length ? " AND org IN (SELECT value FROM json_each(?))" : "",
    c.weights ? WEIGHTS_SQL[c.weights] : "",
    c.task_kind ? ` AND (${TASK_KIND_SQL}) = ?` : "",
    c.ctx_min === null ? "" : " AND context_tokens >= ?",
    c.ctx_max === null ? "" : " AND context_tokens <= ?",
    c.params_min === null ? "" : " AND params >= ?",
    c.params_max === null ? "" : " AND params <= ?",
  ].join("");
}

/**
 * `orgs`: every stored organization name of the labs in `criteria.labs`.
 * Order matches `criteriaSql`: labs, task kind, then the numeric bounds.
 */
export function criteriaBinds(
  c: ModelReleaseCriteria,
  orgs: readonly string[]
): unknown[] {
  return [
    ...(c.labs.length ? [JSON.stringify(orgs)] : []),
    ...(c.task_kind ? [c.task_kind] : []),
    ...(c.ctx_min === null ? [] : [c.ctx_min]),
    ...(c.ctx_max === null ? [] : [c.ctx_max]),
    ...(c.params_min === null ? [] : [c.params_min * 1e9]),
    ...(c.params_max === null ? [] : [c.params_max * 1e9]),
  ];
}

/**
 * Placeholders in order: since, until, the binds of `criteriaBinds`, row
 * limit. Every filter is in the CTE's WHERE, before ORDER and LIMIT, so a
 * page of rows is a page of matches and paging by day stays whole.
 */
export function modelReleasesSql(
  filter: ModelReleaseFilter,
  criteria: ModelReleaseCriteria = NO_CRITERIA
): string {
  return `WITH r AS (
  SELECT * FROM model_releases
  WHERE released_at >= ? AND released_at < ?${FILTER_SQL[filter]}${criteriaSql(criteria)}
  ORDER BY released_at DESC, key
  LIMIT ?
)
SELECT r.key, r.name, r.family, r.org, o.avatar_url AS org_avatar_url, r.released_at, r.weights_url, r.api_url,
       r.license, r.params, r.context_tokens, r.price_in_per_m, r.price_out_per_m,
       r.task, r.source_url, r.announcement_url, r.announcement_image_url, r.description, r.reasoning,
       r.anyrouter_id, r.open_weights, r.base_model, r.flagship,
       CASE WHEN e.status IN ('published', 'merged') THEN e.llm_importance END AS item_importance,
       s.id AS story_id, s.title AS story_title, t.title AS story_title_vi,
       s.source_lang AS story_source_lang, s.published_at AS story_published_at,
       s.llm_importance AS story_importance, s.image_url AS story_image_url
FROM r
LEFT JOIN hf_org_avatars o ON o.org = lower(r.org)
LEFT JOIN items e ON e.url IN (r.weights_url, r.api_url)
LEFT JOIN items s
  ON s.id = CASE WHEN e.status = 'merged' THEN e.duplicate_of ELSE e.id END
 AND s.status = 'published'
LEFT JOIN translations t ON t.item_id = s.id AND t.lang = 'vi'
ORDER BY r.released_at DESC, r.key`;
}

export const MODEL_RELEASES_SQL = modelReleasesSql("all");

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
  image_url: string | null;
}

export const MODEL_STORY_CANDIDATES_SQL = `SELECT s.id, s.title, t.title AS title_vi, s.source_lang, s.published_at, s.image_url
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

const X_STATUS_PATH = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})\/?$/;

function xHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^(?:www|mobile)\./, "");
}

/**
 * The x.com status a stored item points at, or null. `twitter.com` is rewritten
 * to x.com. An image CDN (`pbs.twimg.com` and the other `twimg.com` hosts) is
 * not a post, so it is never the link.
 */
export function xPostUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = xHost(url.hostname);
  if (host.endsWith(".twimg.com") || host === "twimg.com") return null;
  if (host !== "x.com" && host !== "twitter.com") return null;
  const match = X_STATUS_PATH.exec(url.pathname);
  if (!match) return null;
  return `https://x.com/${match[1]}/status/${match[2]}`;
}

/** A stored item that might be an X post naming a model. */
export interface ModelXItem {
  url: string;
  title: string;
  title_vi?: string | null;
  published_at?: number;
  importance?: number | null;
}

function namesPhrase(
  phrase: string,
  item: Pick<ModelXItem, "title" | "title_vi">
): boolean {
  if (!phrase.trim()) return false;
  return storyNamesModel({
    name: phrase,
    family: "",
    org: "",
    story_title: item.title,
    story_title_vi: item.title_vi ?? null,
  });
}

/**
 * The clearest stored X post that names this model, or null. The name rule is
 * `storyNamesModel` on the model's own name and its family. A post that only
 * names the lab does not name the model, and a CDN URL is not a post. One
 * post is enough: the model's name beats the family, then a higher importance,
 * then the shorter title.
 */
export function matchModelXPost(
  model: { name: string; family: string; org: string },
  items: readonly ModelXItem[]
): string | null {
  let best: {
    url: string;
    clarity: number;
    importance: number;
    length: number;
  } | null = null;
  for (const item of items) {
    const url = xPostUrl(item.url);
    if (!url) continue;
    // The lab alone is not the model. `storyNamesModel` would count `org`.
    const named = storyNamesModel({
      name: model.name,
      family: model.family,
      org: "",
      story_title: item.title,
      story_title_vi: item.title_vi ?? null,
    });
    if (!named) continue;
    const clarity = namesPhrase(model.name, item)
      ? 2
      : namesPhrase(model.family, item)
        ? 1
        : 0;
    if (!clarity) continue;
    const importance = item.importance ?? -1;
    const length = item.title.length;
    const better =
      !best ||
      clarity > best.clarity ||
      (clarity === best.clarity && importance > best.importance) ||
      (clarity === best.clarity &&
        importance === best.importance &&
        length < best.length) ||
      (clarity === best.clarity &&
        importance === best.importance &&
        length === best.length &&
        url < best.url);
    if (better) best = { url, clarity, importance, length };
  }
  return best?.url ?? null;
}

function groupId(date: string, org: string, family: string): string {
  return `${date}:${org}/${family}`.toLowerCase().replace(/\s+/g, "-");
}

/**
 * How one stored row is listed. A trailing settings suffix is the same model,
 * so those rows share one id across days and the title drops the suffix. A
 * different size keeps its own id (`Qwen4-35B` is not `Qwen4-72B`). The
 * stored `family` is not trusted when it still contains the suffix: rows
 * already in D1 were written before that strip.
 */
export function modelListIdentity(
  row: Pick<ModelReleaseRow, "name" | "family" | "org" | "released_at">
): { id: string; family: string; date: string; setting: boolean } | null {
  const date = archiveDateOfSec(row.released_at);
  if (!date) return null;
  const stripped = stripSettingSuffix(row.name);
  if (stripped !== row.name.trim()) {
    const asFamily = modelFamily(stripped);
    return {
      id: groupId("model", row.org, stripped),
      family: asFamily === stripped ? asFamily : stripped,
      date,
      setting: true,
    };
  }
  const family = stripSettingSuffix(row.family) || row.family;
  return { id: groupId(date, row.org, family), family, date, setting: false };
}

function sharedTaskKind(
  models: readonly { task: string | null; name: string }[]
): ModelTaskKind | null {
  const kinds = new Set<ModelTaskKind>();
  for (const model of models) {
    const kind = modelTaskKind(model.task, model.name);
    if (kind) kinds.add(kind);
  }
  return kinds.size === 1 ? [...kinds][0] : null;
}

/** One entry per (benchmark, source): the best of them, in registry order. */
function bestScores(scores: readonly BenchmarkScore[]): BenchmarkScore[] {
  const best = new Map<string, BenchmarkScore>();
  for (const score of scores) {
    const id = `${score.benchmark}\n${score.source}`;
    const held = best.get(id);
    const higher = benchmarkDef(score.benchmark)?.higherIsBetter ?? true;
    if (!held || (higher ? score.value > held.value : score.value < held.value))
      best.set(id, score);
  }
  return sortScores([...best.values()]);
}

/**
 * The rows of one model (its settings and spellings) with the row that stands
 * for it first: the bare-named one, else the first read.
 */
export function bareFirst<T extends { name: string }>(rows: readonly T[]): T[] {
  const bare = (row: T) => stripSettingSuffix(row.name) === row.name.trim();
  return [...rows].sort((a, b) => Number(bare(b)) - Number(bare(a)));
}

/** The first row that states a fact gives it. */
export function stated<T, K extends keyof T>(
  rows: readonly T[],
  field: K
): T[K] {
  return (rows.find((row) => row[field] != null) ?? rows[0])[field];
}

/**
 * The key `bareFirst` rows are listed under. The compare page reads scores by
 * key, so a scored row's key beats an unscored one.
 */
export function listedKey(
  rows: readonly { key: string }[],
  scored: (key: string) => boolean
): string {
  return (rows.find((row) => scored(row.key)) ?? rows[0]).key;
}

function modelName(rows: readonly { name: string }[]): string {
  return rows
    .map((row) => stripSettingSuffix(row.name))
    .reduce(preferredModelName);
}

function listedModel(
  variants: readonly ModelReleaseRow[],
  scores: ReadonlyMap<string, readonly BenchmarkScore[]>
): ModelReleaseModel {
  const rows = bareFirst(variants);
  const weights = stated(rows, "weights_url");
  const merged = bestScores(rows.flatMap((r) => scores.get(r.key) ?? []));
  return {
    key: listedKey(rows, (key) => (scores.get(key)?.length ?? 0) > 0),
    name: modelName(rows),
    kind: modelKind(
      weights,
      rows.some((r) => r.open_weights === 1)
    ),
    released_at: Math.min(...rows.map((r) => r.released_at)),
    license: stated(rows, "license"),
    params: stated(rows, "params"),
    context_tokens: stated(rows, "context_tokens"),
    price_in_per_m: stated(rows, "price_in_per_m"),
    price_out_per_m: stated(rows, "price_out_per_m"),
    task: stated(rows, "task"),
    weights_url: weights,
    api_url: stated(rows, "api_url"),
    source_url: stated(rows, "source_url"),
    announcement_url: stated(rows, "announcement_url"),
    announcement_image_url: stated(rows, "announcement_image_url") ?? null,
    description: stated(rows, "description") ?? null,
    reasoning: stated(rows, "reasoning") ?? null,
    x_post_url: null,
    anyrouter_url: anyRouterUrl(stated(rows, "anyrouter_id")),
    scores: merged,
    benchmarks: legacyBenchmarks(merged),
  };
}

/**
 * Rows to releases. Models of one family from one organization on one day
 * are one release (a family drop ships many sizes at once). Names that differ
 * only by a reasoning or settings suffix are one model on the earliest day,
 * listed once (`listedModel`), even when the stored family still has the suffix. Order: newest day first,
 * then the most important release of that day, then the latest, then id, so
 * equal rows always come back in the same order.
 */
export function groupModelReleases(
  rows: readonly ModelReleaseRow[],
  lang: Lang,
  candidates: readonly ModelStoryCandidate[] = [],
  scores: ReadonlyMap<string, readonly BenchmarkScore[]> = new Map(),
  xPosts: readonly ModelXItem[] = []
): ModelRelease[] {
  const groups = new Map<string, ModelRelease>();
  const storyImportance = new Map<string, number | null>();
  /** Each release's rows by model identity. */
  const members = new Map<ModelRelease, Map<string, ModelReleaseRow[]>>();
  /** Releases that hold a row with a settings suffix. */
  const withSettings = new Set<ModelRelease>();
  for (const row of rows) {
    const listed = modelListIdentity(row);
    if (!listed) continue;
    const id = listed.id;
    const identity = modelIdentity(row.org, row.name);
    const hasSetting = stripSettingSuffix(row.name) !== row.name.trim();
    let group = groups.get(id);
    if (!group) {
      for (const existing of groups.values()) {
        if (!members.get(existing)?.has(identity)) continue;
        const sameFamily =
          modelIdentity(existing.org, existing.family) ===
          modelIdentity(row.org, listed.family);
        if (hasSetting || withSettings.has(existing) || sameFamily) {
          group = existing;
          break;
        }
      }
    }
    if (!group) {
      group = {
        id,
        family: listed.family,
        org: row.org,
        logo: modelOrgLogo(row.org, row.org_avatar_url),
        date: listed.date,
        released_at: row.released_at,
        kind: "api",
        task_kind: null,
        upstream: true,
        flagship: false,
        importance: null,
        accent_light: labColor(labId(row.org)).light,
        accent_dark: labColor(labId(row.org)).dark,
        models: [],
        stories: [],
      };
      groups.set(id, group);
    }
    if (hasSetting) withSettings.add(group);
    const byModel = members.get(group) ?? new Map<string, ModelReleaseRow[]>();
    members.set(group, byModel);
    const variants = byModel.get(identity) ?? [];
    if (!variants.some((r) => r.key === row.key)) variants.push(row);
    byModel.set(identity, variants);
    if (row.released_at < group.released_at) {
      group.released_at = row.released_at;
      // The earliest day wins for every merged listing, not only a settings
      // suffix: the page cursor reads this date, so a later day would list the
      // same model again on the next page.
      group.date = listed.date;
    }
    if (modelKind(row.weights_url, row.open_weights) === "open-weight")
      group.kind = "open-weight";
    if (row.base_model) group.upstream = false;
    if (row.flagship === 1) group.flagship = true;
    const linked =
      Boolean(row.story_id && row.story_title) &&
      storyNamesModel({ ...row, family: listed.family });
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
        image_url: row.story_image_url || null,
      });
      storyImportance.set(row.story_id, row.story_importance);
    }
  }
  const releases = [...groups.values()];
  for (const release of releases) {
    release.models = [...(members.get(release)?.values() ?? [])].map(
      (variants) => listedModel(variants, scores)
    );
    release.models.sort(
      (a, b) => a.released_at - b.released_at || a.name.localeCompare(b.name)
    );
    release.stories.sort(
      (a, b) =>
        (storyImportance.get(b.id) ?? -1) - (storyImportance.get(a.id) ?? -1) ||
        a.published_at - b.published_at
    );
    release.task_kind = sharedTaskKind(release.models);
    addStoriesNamingRelease(release, candidates, lang);
    attachXPosts(release, xPosts);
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
      image_url: c.image_url || null,
    });
  }
}

const X_POST_EARLY_SEC = 86400;

/** One X post per model, from posts published around that model's release. */
function attachXPosts(
  release: ModelRelease,
  posts: readonly ModelXItem[]
): void {
  for (const model of release.models) {
    const from = model.released_at - X_POST_EARLY_SEC;
    const to = model.released_at + MODEL_STORY_LATE_SEC;
    const windowed = posts.filter((post) => {
      const at = post.published_at;
      return at === undefined || (at >= from && at <= to);
    });
    model.x_post_url = matchModelXPost(
      { name: model.name, family: release.family, org: release.org },
      windowed
    );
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

export function usd(n: number): string {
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

export interface ModelReleasesOptions {
  lang: Lang;
  /** A window of 1-14 days ending at `before` (or now), as `/api/feed`
   *  takes it. Without it the response is a page of the history. */
  days?: number;
  /** An ICT day, YYYY-MM-DD: only releases on earlier days. */
  before?: string;
  filter?: ModelReleaseFilter;
  criteria?: ModelReleaseCriteria;
  /** Releases per history page, 1 to `MODEL_RELEASES_PAGE_MAX`. */
  limit?: number;
  nowMs?: number;
}

/**
 * The whole days of a history page: days newest first until at least
 * `limit` releases. When the read hit its row cap, the oldest day it read
 * may be cut short, so it is left for the next page, unless it is the only
 * day (then the rest of that day is skipped). `next_before` is the oldest
 * day taken while older rows remain.
 */
export function pageByDay(
  releases: readonly ModelRelease[],
  limit: number,
  capped: boolean
): { releases: ModelRelease[]; next_before: string | null } {
  const days: string[] = [];
  for (const r of releases) if (days.at(-1) !== r.date) days.push(r.date);
  const whole = capped && days.length > 1 ? days.slice(0, -1) : days;
  const taken = new Set<string>();
  let count = 0;
  for (const day of whole) {
    if (count >= limit) break;
    taken.add(day);
    count += releases.filter((r) => r.date === day).length;
  }
  const page = releases.filter((r) => taken.has(r.date));
  const more = capped || taken.size < days.length;
  return {
    releases: page,
    next_before: more ? (page.at(-1)?.date ?? null) : null,
  };
}

/** Stored X posts in the same window `storiesBetween` reads stories. */
export const MODEL_X_POSTS_SQL = `SELECT i.url AS url, i.title AS title, t.title AS title_vi,
       i.published_at AS published_at, i.llm_importance AS importance
FROM items i
LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
WHERE i.status IN ('published', 'merged')
  AND i.published_at >= ? AND i.published_at < ?
  AND (
    i.url LIKE 'https://x.com/%/status/%'
    OR i.url LIKE 'https://twitter.com/%/status/%'
    OR i.url LIKE 'https://www.x.com/%/status/%'
    OR i.url LIKE 'https://www.twitter.com/%/status/%'
    OR i.url LIKE 'https://mobile.x.com/%/status/%'
    OR i.url LIKE 'https://mobile.twitter.com/%/status/%'
  )
ORDER BY i.published_at DESC
LIMIT ?`;

export const MODEL_X_POST_LIMIT = 2000;

export async function xPostsBetween(
  db: DbReader,
  since: number,
  until: number
): Promise<ModelXItem[]> {
  if (!Number.isFinite(since) || !Number.isFinite(until)) return [];
  const { results } = await db
    .prepare(MODEL_X_POSTS_SQL)
    .bind(
      since - X_POST_EARLY_SEC,
      until + MODEL_STORY_LATE_SEC,
      MODEL_X_POST_LIMIT
    )
    .all<ModelXItem>();
  return results ?? [];
}

export async function storiesBetween(
  db: DbReader,
  rows: readonly ModelReleaseRow[],
  since: number,
  until: number
): Promise<ModelStoryCandidate[]> {
  if (!rows.length) return [];
  const { results } = await db
    .prepare(MODEL_STORY_CANDIDATES_SQL)
    .bind(
      since - 86400,
      until + MODEL_STORY_LATE_SEC,
      MODEL_STORY_CANDIDATE_LIMIT
    )
    .all<ModelStoryCandidate>();
  return results ?? [];
}

interface OrgCount {
  org: string;
  n: number;
  avatar_url?: string | null;
}

/** The lab's name for a facet: a curated name, else its most common organization name. */
function labFacets(orgs: readonly OrgCount[]): ModelReleaseFacets["labs"] {
  const labs = new Map<string, { count: number; names: OrgCount[] }>();
  for (const row of orgs) {
    const key = labId(row.org);
    const lab = labs.get(key) ?? { count: 0, names: [] };
    lab.count += row.n;
    lab.names.push({
      org: row.org
        .split(",")[0]
        .replace(/\(.*?\)/g, "")
        .trim(),
      n: row.n,
      avatar_url: row.avatar_url,
    });
    labs.set(key, lab);
  }
  return [...labs]
    .map(([key, lab]) => {
      const ranked = [...lab.names].sort(
        (a, b) => b.n - a.n || a.org.localeCompare(b.org)
      );
      const name =
        (LAB_NAMES as Record<string, string>)[key] ?? ranked[0]?.org ?? key;
      const avatar = ranked.find((item) => item.avatar_url)?.avatar_url ?? null;
      return {
        key,
        name,
        count: lab.count,
        logo: modelOrgLogo(key, avatar) ?? modelOrgLogo(name, avatar),
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const FACETS_SQL = `SELECT
  sum(CASE WHEN weights_url IS NOT NULL OR open_weights = 1 THEN 1 ELSE 0 END) AS open,
  count(*) AS total,
  count(params) AS params_known, min(params) AS params_min, max(params) AS params_max,
  count(context_tokens) AS ctx_known, min(context_tokens) AS ctx_min, max(context_tokens) AS ctx_max
FROM model_releases`;

interface FacetsRow {
  open: number | null;
  total: number;
  params_known: number;
  params_min: number | null;
  params_max: number | null;
  ctx_known: number;
  ctx_min: number | null;
  ctx_max: number | null;
}

const billions = (n: number | null) =>
  n === null ? null : Number((n / 1e9).toFixed(3));

async function modelFacets(
  db: DbReader,
  orgs: readonly OrgCount[]
): Promise<ModelReleaseFacets> {
  const { results } = await db.prepare(FACETS_SQL).all<FacetsRow>();
  const f = results?.[0];
  const open = f?.open ?? 0;
  return {
    labs: labFacets(orgs),
    weights: { open, closed: (f?.total ?? 0) - open },
    params: {
      known: f?.params_known ?? 0,
      min: billions(f?.params_min ?? null),
      max: billions(f?.params_max ?? null),
    },
    context: {
      known: f?.ctx_known ?? 0,
      min: f?.ctx_min ?? null,
      max: f?.ctx_max ?? null,
    },
  };
}

const RELATED_LIMIT = 3;

interface RelatedRow {
  key: string;
  name: string;
  org: string;
  family: string;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
}

/**
 * Fills `related` with same-family models that this page does not already
 * list. Models on the page are left for the client, which can see them.
 */
async function attachRelated(
  db: DbReader,
  releases: ModelRelease[]
): Promise<void> {
  const families = [...new Set(releases.map((release) => release.family))];
  if (families.length === 0) return;
  const onPage = new Set(
    releases.flatMap((release) =>
      release.models.map((model) => modelIdentity(release.org, model.name))
    )
  );
  const { results } = await db
    .prepare(
      `SELECT key, name, org, family, price_in_per_m, price_out_per_m
       FROM model_releases
       WHERE family IN (SELECT value FROM json_each(?))
       ORDER BY released_at DESC
       LIMIT 400`
    )
    .bind(JSON.stringify(families))
    .all<RelatedRow>();
  const extra = (results ?? []).filter(
    (row) => !onPage.has(modelIdentity(row.org, row.name))
  );
  if (extra.length === 0) return;
  const scores = await loadScores(
    db,
    extra.map((row) => row.key)
  );
  const byFamily = new Map<string, Map<string, RelatedRow[]>>();
  for (const row of extra) {
    const id = `${row.org}\n${row.family}`;
    const byModel = byFamily.get(id) ?? new Map<string, RelatedRow[]>();
    const identity = modelIdentity(row.org, row.name);
    byModel.set(identity, [...(byModel.get(identity) ?? []), row]);
    byFamily.set(id, byModel);
  }
  for (const release of releases) {
    const pool = byFamily.get(`${release.org}\n${release.family}`);
    const related = [...(pool?.values() ?? [])]
      .slice(0, RELATED_LIMIT)
      .map((variants) => {
        const rows = bareFirst(variants);
        return {
          key: rows[0].key,
          name: modelName(rows),
          org: rows[0].org,
          price_in_per_m: stated(rows, "price_in_per_m"),
          price_out_per_m: stated(rows, "price_out_per_m"),
          scores: bestScores(rows.flatMap((r) => scores.get(r.key) ?? [])),
        };
      });
    if (related.length === 0) continue;
    for (const model of release.models) model.related = related;
  }
}

/**
 * With `days`: the releases of that window (the RSS feed and shipped app
 * builds). Without: one page of the history, newest first, ending on a
 * whole day, filtered in SQL so a page is never empty while older matching
 * releases exist.
 */
export async function getModelReleases(
  db: DbReader,
  opts: ModelReleasesOptions
): Promise<ModelReleasesResponse> {
  const filter = opts.filter ?? "all";
  const criteria = opts.criteria ?? NO_CRITERIA;
  const firstPage = opts.days === undefined && !opts.before;
  const orgCounts =
    firstPage || criteria.labs.length
      ? ((
          await db
            .prepare(
              `SELECT m.org AS org, count(*) AS n, max(a.avatar_url) AS avatar_url
               FROM model_releases m
               LEFT JOIN hf_org_avatars a ON a.org = lower(m.org)
               GROUP BY m.org`
            )
            .all<OrgCount>()
        ).results ?? [])
      : [];
  const orgs = orgCounts
    .map((o) => o.org)
    .filter((org) => criteria.labs.includes(labId(org)));
  const binds = criteriaBinds(criteria, orgs);
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const base = {
    lang: opts.lang,
    before: opts.before ?? null,
    filter,
    criteria,
    credit: MODEL_HISTORY_CREDIT,
    ...benchmarkCatalog(),
  };
  if (opts.days !== undefined) {
    const until = opts.before ? dayBoundsSec(opts.before).start : nowSec;
    const since = until - opts.days * 86400;
    const { results } = await db
      .prepare(modelReleasesSql(filter, criteria))
      .bind(since, until, ...binds, MODEL_RELEASES_ROW_LIMIT)
      .all<ModelReleaseRow>();
    const rows = results ?? [];
    const [stories, scores, xPosts] = await Promise.all([
      storiesBetween(db, rows, since, until),
      loadScores(
        db,
        rows.map((r) => r.key)
      ),
      xPostsBetween(db, since, until),
    ]);
    const releases = groupModelReleases(
      rows,
      opts.lang,
      stories,
      scores,
      xPosts
    );
    await attachRelated(db, releases);
    return {
      ...base,
      days: opts.days,
      facets: null,
      next_before: null,
      releases,
    };
  }
  const until = opts.before
    ? dayBoundsSec(opts.before).start
    : nowSec + 2 * 86400;
  const { results } = await db
    .prepare(modelReleasesSql(filter, criteria))
    .bind(0, until, ...binds, MODEL_RELEASES_PAGE_ROW_LIMIT)
    .all<ModelReleaseRow>();
  const rows = results ?? [];
  const modelCount = new Set(rows.map((r) => r.key)).size;
  const grouped = groupModelReleases(rows, opts.lang);
  const page = pageByDay(
    grouped,
    Math.min(
      Math.max(opts.limit ?? MODEL_RELEASES_PAGE_LIMIT, 1),
      MODEL_RELEASES_PAGE_MAX
    ),
    modelCount === MODEL_RELEASES_PAGE_ROW_LIMIT
  );
  const taken = new Set(page.releases.map((r) => r.id));
  const pageRows = rows.filter((r) => {
    const listed = modelListIdentity(r);
    if (!listed) return false;
    if (taken.has(listed.id)) return true;
    const identity = modelIdentity(r.org, r.name);
    return page.releases.some((release) =>
      release.models.some(
        (model) => modelIdentity(release.org, model.name) === identity
      )
    );
  });
  const times = pageRows.map((r) => r.released_at);
  let stories: ModelStoryCandidate[] = [];
  let scores = new Map<string, BenchmarkScore[]>();
  let xPosts: ModelXItem[] = [];
  if (times.length) {
    const from = Math.min(...times);
    const to = Math.max(...times);
    [stories, scores, xPosts] = await Promise.all([
      storiesBetween(db, pageRows, from, to),
      loadScores(
        db,
        pageRows.map((r) => r.key)
      ),
      xPostsBetween(db, from, to),
    ]);
  }
  const releases = times.length
    ? groupModelReleases(pageRows, opts.lang, stories, scores, xPosts)
    : [];
  await attachRelated(db, releases);
  return {
    ...base,
    days: null,
    facets: firstPage ? await modelFacets(db, orgCounts) : null,
    next_before: page.next_before,
    releases,
  };
}
