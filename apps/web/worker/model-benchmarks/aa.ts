/**
 * Artificial Analysis, the optional second source. It needs a free API key
 * (the AA_API_KEY Worker secret, sent as `x-api-key`); without one nothing
 * here runs and no request is made. Only the documented JSON API is read,
 * never the site's HTML. The attribution AA asks for ("Artificial Analysis"
 * with a link) is shown beside every AA score.
 *
 * The free list (`/language/models/free`) is paginated and, on the free
 * tier, states headline indexes and input/output prices rather than every
 * per-benchmark score. A paid body that still nests `gpqa` and the rest
 * under `evaluations` is read too. A response of another shape yields no
 * rows, which the sync treats as a failed fetch and keeps what is stored.
 */
import { type ApiKey, fetchWithApiKeys, parseApiKeys } from "../api-keys.js";
import type { ModelReleaseFacts } from "../model-releases/facts.js";
import { modelIdentity } from "../model-releases/lines.js";
import { SOURCE_USER_AGENT } from "../sources/http.js";
import { BENCHMARKS, beats } from "./registry.js";
import type { SourceRow } from "./source-rows.js";

export const AA_MODELS_URL =
  "https://artificialanalysis.ai/api/v2/language/models/free";
export const AA_SITE_URL = "https://artificialanalysis.ai/";
const FETCH_TIMEOUT_MS = 20_000;
/** The free list pages at 200. Eight pages is 1,600 models, past the catalog. */
const PAGE_CAP = 8;
/**
 * The intelligence index used to be stored as Epoch's ECI. A download still
 * names `eci` so those rows are deleted instead of left under the wrong benchmark.
 */
export const AA_RETIRED_BENCHMARKS = ["eci"] as const;

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** One Artificial Analysis model: the scores it states, and the listing
 *  facts used when no stored model already has this name. */
export interface AaModelListing {
  key: string;
  name: string;
  org: string;
  releasedAt: number;
  sourceUrl: string;
  priceInPerM: number | null;
  priceOutPerM: number | null;
  rows: SourceRow[];
}

function money(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/** Listings in one page of the AA models response. */
export function aaListings(body: unknown): AaModelListing[] {
  const data = Array.isArray(body) ? body : rec(body).data;
  const out: AaModelListing[] = [];
  for (const entry of Array.isArray(data) ? data : []) {
    const model = rec(entry);
    const name = text(model.name);
    const org = text(rec(model.model_creator).name);
    const asOf = text(model.release_date).slice(0, 10);
    if (!name || !org || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) continue;
    // One model can be listed once per effort setting: keep every listing so
    // `collapse` can pick its best score, and let the callers dedupe by name.
    const key = `aa:${modelIdentity(org, name)}`;
    const slug = text(model.slug);
    const url = slug ? `${AA_SITE_URL}models/${slug}` : AA_SITE_URL;
    const evaluations = rec(model.evaluations);
    const taskCost = money(
      rec(rec(model.artificial_analysis_intelligence_index_cost).cost_per_task)
        .total_cost
    );
    const rows: SourceRow[] = [];
    for (const def of BENCHMARKS) {
      if (!def.aa) continue;
      const raw = evaluations[def.aa.field] ?? model[def.aa.field];
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      const value = Number((raw * def.aa.factor).toFixed(6));
      if (value < 0 || (def.unit === "pct" && value > 100.0001)) continue;
      rows.push({
        source: "aa",
        benchmark: def.id,
        sourceModel: name,
        sourceOrg: org,
        value,
        asOf,
        url,
        cost: def.id === "aa_intelligence" ? taskCost : null,
        variant: slug || name,
      });
    }
    const pricing = rec(model.pricing);
    const releasedAt = Math.floor(Date.parse(`${asOf}T12:00:00Z`) / 1000);
    out.push({
      key,
      name,
      org,
      releasedAt,
      sourceUrl: url,
      priceInPerM: money(pricing.price_1m_input_tokens),
      priceOutPerM: money(pricing.price_1m_output_tokens),
      rows,
    });
  }
  return out;
}

/** AA's models as source rows, one per model and registry benchmark that
 *  names an `aa` field. */
export function aaSourceRows(body: unknown): SourceRow[] {
  return collapse(aaListings(body).flatMap((model) => model.rows));
}

/** AA may list one model name twice, once per effort setting; keep the best
 *  score, ties by variant. */
function collapse(rows: SourceRow[]): SourceRow[] {
  const best = new Map<string, SourceRow>();
  for (const row of rows) {
    const def = BENCHMARKS.find((b) => b.id === row.benchmark);
    const key = `${row.benchmark}\n${modelIdentity(row.sourceOrg, row.sourceModel)}`;
    const kept = best.get(key);
    if (
      !kept ||
      (def && beats(def, row.value, kept.value)) ||
      (row.value === kept.value && row.variant < kept.variant)
    )
      best.set(key, row);
  }
  return [...best.values()];
}

export interface AaCatalog {
  rows: SourceRow[];
  models: AaModelListing[];
}

/**
 * Release facts for AA models that are not already stored under this key or
 * the same lab and name. A match stays the existing row: AA must not
 * overwrite a listing's price or date.
 */
export function unmatchedAaFacts(
  models: readonly AaModelListing[],
  stored: readonly { key: string; org: string; name: string }[]
): ModelReleaseFacts[] {
  const keys = new Set(stored.map((row) => row.key));
  const identities = new Set(
    stored.map((row) => modelIdentity(row.org, row.name))
  );
  const out: ModelReleaseFacts[] = [];
  for (const model of models) {
    if (
      keys.has(model.key) ||
      identities.has(modelIdentity(model.org, model.name))
    )
      continue;
    keys.add(model.key);
    identities.add(modelIdentity(model.org, model.name));
    out.push({
      key: model.key,
      name: model.name,
      org: model.org,
      releasedAt: model.releasedAt,
      weightsUrl: null,
      apiUrl: null,
      license: null,
      params: null,
      contextTokens: null,
      priceInPerM: model.priceInPerM,
      priceOutPerM: model.priceOutPerM,
      task: "language",
      paperIds: [],
      benchmarks: [],
      sourceUrl: model.sourceUrl,
      openWeights: null,
      baseModel: null,
      notable: false,
      description: null,
      reasoning: null,
    });
  }
  return out;
}

async function fetchAaPage(
  keys: readonly ApiKey[],
  page: number,
  fetcher: typeof fetch
): Promise<unknown> {
  const url = page === 1 ? AA_MODELS_URL : `${AA_MODELS_URL}?page=${page}`;
  const res = await fetchWithApiKeys("aa", keys, (key) =>
    fetcher(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        "User-Agent": SOURCE_USER_AGENT,
        "x-api-key": key,
      },
    })
  );
  if (!res.ok) throw new Error(`artificial analysis returned ${res.status}`);
  return res.json();
}

/** Every page of the free list, or null when no key is set. Throws on a failed request. */
export async function fetchAaCatalog(
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch
): Promise<AaCatalog | null> {
  const keys = parseApiKeys(apiKey, "AA_API_KEY");
  if (keys.length === 0) return null;
  const models: AaModelListing[] = [];
  const rows: SourceRow[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= PAGE_CAP; page++) {
    const body = await fetchAaPage(keys, page, fetcher);
    for (const model of aaListings(body)) {
      // Every setting's scores go to `collapse`; the model itself counts once.
      rows.push(...model.rows);
      if (seen.has(model.key)) continue;
      seen.add(model.key);
      models.push(model);
    }
    if (rec(rec(body).pagination).has_more !== true) break;
  }
  return { models, rows: collapse(rows) };
}

/** Rows from AA, or null when no key is set. `apiKey` may be a comma-separated chain. Throws on a failed request. */
export async function fetchAaRows(
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch
): Promise<SourceRow[] | null> {
  const catalog = await fetchAaCatalog(apiKey, fetcher);
  return catalog ? catalog.rows : null;
}
