/**
 * The `model-specs` ingest step (ALGORITHM.md, "Context window and price"):
 * fills the context window and price of a model AnyRouter's catalog did not
 * state, first from OpenRouter's public catalog, then, for an open-weight
 * model with a Hugging Face repo, from the repo's `config.json`.
 *
 * Matching is exact: the id a model has in OpenRouter's id space (the id
 * AnyRouter linked, else the one `catalogIdOf` reads), then a Hugging Face
 * repo named by `hugging_face_id`, then the punctuation-free form of
 * `anyRouterMatcher`, which answers only when one catalog id spells it. There
 * is no fuzzy match; a model no entry names stays empty and is counted.
 *
 * Cost per run: one OpenRouter request, only when a stored model still lacks
 * a window or a price, plus at most `HF_CONFIGS_PER_RUN` config requests, each
 * repo asked once (`config_checked_at`) and again only after
 * `HF_RECHECK_SEC`. D1 writes only rows that change.
 */
import { SOURCE_USER_AGENT } from "../sources/http.js";
import {
  anyRouterMatcher,
  catalogIdOf,
  fetchAnyRouterCatalog,
} from "./anyrouter.js";
import { modelIdentity } from "./lines.js";
import {
  anyRouterSpecs,
  type ContextSource,
  hfConfigContext,
  openRouterSpecs,
  SPEC_COLUMNS,
  type SpecRow,
  type Specs,
  specStatements,
} from "./specs.js";

const OPENROUTER_CATALOG_URL = "https://openrouter.ai/api/v1/models";
const HF_REPO_RE = /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/?$/;
const FETCH_TIMEOUT_MS = 15_000;
/** Config requests per run: with the OpenRouter request, the run's whole
 *  outbound cost, well under the Worker's subrequest limit. */
export const HF_CONFIGS_PER_RUN = 10;
/** A repo that stated no window is asked again after this long. */
export const HF_RECHECK_SEC = 30 * 86400;
/** A row the catalogs did not fill is looked up again after a day. */
export const CATALOG_RECHECK_SEC = 86400;
/** Statements per D1 batch. */
const UPDATE_BATCH = 100;

type Entry = Record<string, unknown> & { id: string };

/** The models OpenRouter lists. Throws on a failed request or an empty list. */
export async function fetchOpenRouterCatalog(
  fetcher: typeof fetch = fetch
): Promise<Entry[]> {
  const res = await fetcher(OPENROUTER_CATALOG_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json", "User-Agent": SOURCE_USER_AGENT },
  });
  if (!res.ok) throw new Error(`openrouter catalog returned ${res.status}`);
  const body = (await res.json()) as { data?: unknown };
  const entries = (Array.isArray(body.data) ? body.data : []).flatMap((m) => {
    const id = (m as { id?: unknown } | null)?.id;
    return typeof id === "string" && id ? [m as Entry] : [];
  });
  if (entries.length === 0)
    throw new Error("openrouter catalog lists no model");
  return entries;
}

interface SpecCandidate extends SpecRow {
  org: string;
  name: string;
  api_url: string | null;
  anyrouter_id: string | null;
  weights_url: string | null;
  released_at: number;
  config_checked_at: number | null;
  catalog_checked_at: number | null;
}

/** Epoch's key squashes "Command A+" to `commanda`, the key of "Command A", so
 *  a spelling match must agree on the plus sign the squash drops. */
const hasPlus = (name: unknown) =>
  typeof name === "string" && name.includes("+");

/**
 * The catalog entry a stored model is, or undefined. A `hf:` model is the
 * entry whose `hugging_face_id` is its repo (when one entry names it). Else
 * the entry its OpenRouter-space id spells. Else the one entry of the same lab
 * and name by `modelIdentity` (the lab alias table of `logos.ts`, then the
 * name with only letters and digits): `mistral` and `mistralai` are one lab.
 * An identity or spelling two entries share answers nothing, and so does one
 * whose name differs from the model's by a plus sign.
 */
export function catalogMatcher(
  entries: readonly Entry[]
): (
  row: Pick<SpecCandidate, "key" | "org" | "name" | "api_url" | "anyrouter_id">
) => Entry | undefined {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const byIdSpelling = anyRouterMatcher([...byId.keys()]);
  const byRepo = new Map<string, Entry | null>();
  for (const entry of entries) {
    const repo =
      typeof entry.hugging_face_id === "string"
        ? entry.hugging_face_id.toLowerCase()
        : "";
    if (repo) byRepo.set(repo, byRepo.has(repo) ? null : entry);
  }
  const byIdentity = new Map<string, Entry | null>();
  for (const entry of entries) {
    const slash = entry.id.indexOf("/");
    if (slash < 1) continue;
    const identity = modelIdentity(
      entry.id.slice(0, slash),
      entry.id.slice(slash + 1)
    );
    byIdentity.set(identity, byIdentity.has(identity) ? null : entry);
  }
  return (row) => {
    if (row.key.startsWith("hf:")) {
      const named = byRepo.get(row.key.slice(3));
      if (named) return named;
    }
    const id =
      (row.anyrouter_id && byId.has(row.anyrouter_id)
        ? row.anyrouter_id
        : null) ?? byIdSpelling(catalogIdOf(row));
    const found = id
      ? byId.get(id)
      : (byIdentity.get(modelIdentity(row.org, row.name)) ?? undefined);
    return found && hasPlus(found.name) === hasPlus(row.name)
      ? found
      : undefined;
  };
}

/**
 * The window of a repo's `config.json`. `checked` is false when the answer
 * may change on a retry (a network error, a rate limit, a server error), so
 * the repo is asked again next run; a gated, missing or window-less config is
 * a final answer.
 */
export async function fetchHfContext(
  repo: string,
  fetcher: typeof fetch = fetch
): Promise<{ checked: boolean; contextTokens: number | null }> {
  let res: Response;
  try {
    res = await fetcher(
      `https://huggingface.co/${repo}/resolve/main/config.json`,
      {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          Accept: "application/json",
          "User-Agent": SOURCE_USER_AGENT,
        },
      }
    );
  } catch {
    return { checked: false, contextTokens: null };
  }
  if (res.status === 429 || res.status >= 500)
    return { checked: false, contextTokens: null };
  if (!res.ok) return { checked: true, contextTokens: null };
  try {
    return { checked: true, contextTokens: hfConfigContext(await res.json()) };
  } catch {
    return { checked: true, contextTokens: null };
  }
}

export interface SourceCount {
  /** Models the catalog names, and models it does not. */
  matched: number;
  unmatched: number;
  context: number;
  price: number;
}

export interface ModelSpecsResult {
  /** Stored models still lacking a window or a price when the step began. */
  missing: number;
  openrouter: SourceCount;
  anyrouter: SourceCount;
  /** Config requests answered, and how many gave a window. */
  configChecked: number;
  configFilled: number;
}

const NO_COUNT: SourceCount = {
  matched: 0,
  unmatched: 0,
  context: 0,
  price: 0,
};
export const EMPTY_MODEL_SPECS: ModelSpecsResult = {
  missing: 0,
  openrouter: NO_COUNT,
  anyrouter: NO_COUNT,
  configChecked: 0,
  configFilled: 0,
};

export function describeModelSpecs(r: ModelSpecsResult): string {
  const part = (name: string, c: SourceCount) =>
    `${name} ${c.matched} matched, ${c.unmatched} unmatched, ${c.context} contexts, ${c.price} prices`;
  return `${r.missing} missing; ${part("openrouter", r.openrouter)}; ${part("anyrouter", r.anyrouter)}; hf config ${r.configFilled} of ${r.configChecked} read`;
}

async function writeAll(db: D1Database, statements: D1PreparedStatement[]) {
  for (let i = 0; i < statements.length; i += UPDATE_BATCH)
    await db.batch(statements.slice(i, i + UPDATE_BATCH));
}

/**
 * Fills the rows that still lack a window or a price from one catalog, and
 * records the new values on the row objects, so the next source sees what is
 * left. Returns the statements and the counts.
 */
function fillFromCatalog(
  db: D1Database,
  rows: SpecCandidate[],
  entries: readonly Entry[],
  specsOf: (entry: Entry) => Specs,
  source: ContextSource
): { statements: D1PreparedStatement[]; count: SourceCount } {
  const find = catalogMatcher(entries);
  const statements: D1PreparedStatement[] = [];
  const count = { ...NO_COUNT };
  for (const row of rows) {
    if (!lacksSpecs(row)) continue;
    const entry = find(row);
    if (!entry) {
      count.unmatched++;
      continue;
    }
    count.matched++;
    const specs = specsOf(entry);
    statements.push(...specStatements(db, row, specs, source));
    if (row.context_tokens === null && specs.contextTokens !== null) {
      count.context++;
      row.context_tokens = specs.contextTokens;
    }
    if (hasNoPrice(row) && specs.priceInPerM !== null) {
      count.price++;
      row.price_in_per_m = specs.priceInPerM;
      row.price_out_per_m = specs.priceOutPerM;
    }
  }
  return { statements, count };
}

const hasNoPrice = (row: SpecRow) =>
  row.price_in_per_m === null && row.price_out_per_m === null;
const lacksSpecs = (row: SpecRow) =>
  row.context_tokens === null || hasNoPrice(row);

/**
 * Fills the context window and price of every stored model that lacks one:
 * OpenRouter's catalog first (it states the window and price of the model
 * itself), then AnyRouter's (`anyRouterSpecs`: only for a model OpenRouter
 * does not name, and only a window most of its backends agree on), then the
 * `config.json` of an open-weight model's repo. Each source fills only what
 * is still null, so the first to state a value keeps it.
 */
export async function resolveModelSpecs(
  db: D1Database,
  nowSec: number,
  fetcher: typeof fetch = fetch
): Promise<ModelSpecsResult> {
  const { results } = await db
    .prepare(
      `SELECT ${SPEC_COLUMNS}, org, name, api_url, anyrouter_id, weights_url, released_at, config_checked_at, catalog_checked_at
FROM model_releases
WHERE context_tokens IS NULL OR price_in_per_m IS NULL OR price_out_per_m IS NULL`
    )
    .all<SpecCandidate>();
  const rows = results ?? [];
  const result: ModelSpecsResult = {
    ...EMPTY_MODEL_SPECS,
    missing: rows.length,
  };
  if (rows.length === 0) return result;

  const catalogDue = rows.filter(
    (row) =>
      row.catalog_checked_at === null ||
      row.catalog_checked_at < nowSec - CATALOG_RECHECK_SEC
  );
  const catalogs = [
    {
      name: "openrouter",
      fetch: fetchOpenRouterCatalog,
      specsOf: openRouterSpecs,
    },
    {
      name: "anyrouter",
      fetch: fetchAnyRouterCatalog,
      specsOf: anyRouterSpecs,
    },
  ] as const;
  for (const catalog of catalogDue.length > 0 ? catalogs : []) {
    let entries: Entry[];
    try {
      entries = await catalog.fetch(fetcher);
    } catch (error) {
      console.warn(
        `${catalog.name}-catalog:`,
        error instanceof Error ? error.message : error
      );
      continue;
    }
    const { statements, count } = fillFromCatalog(
      db,
      catalogDue,
      entries,
      catalog.specsOf,
      catalog.name
    );
    await writeAll(db, statements);
    result[catalog.name] = count;
  }
  if (catalogDue.length > 0) {
    await db
      .prepare(
        `UPDATE model_releases SET catalog_checked_at = ?1
WHERE (context_tokens IS NULL OR price_in_per_m IS NULL OR price_out_per_m IS NULL)
  AND (catalog_checked_at IS NULL OR catalog_checked_at < ?2)`
      )
      .bind(nowSec, nowSec - CATALOG_RECHECK_SEC)
      .run();
  }

  const due = rows
    .filter(
      (row) =>
        row.context_tokens === null &&
        row.weights_url !== null &&
        HF_REPO_RE.test(row.weights_url) &&
        (row.config_checked_at === null ||
          row.config_checked_at < nowSec - HF_RECHECK_SEC)
    )
    .sort(
      (a, b) =>
        Number(a.config_checked_at !== null) -
          Number(b.config_checked_at !== null) || b.released_at - a.released_at
    )
    .slice(0, HF_CONFIGS_PER_RUN);
  const configs: D1PreparedStatement[] = [];
  for (const row of due) {
    const repo = HF_REPO_RE.exec(row.weights_url ?? "")?.[1];
    if (!repo) continue;
    const config = await fetchHfContext(repo, fetcher);
    if (!config.checked) break;
    result.configChecked++;
    if (config.contextTokens !== null) result.configFilled++;
    configs.push(
      db
        .prepare(
          `UPDATE model_releases SET
  context_source = CASE WHEN context_tokens IS NULL AND ?1 IS NOT NULL THEN 'hf-config' ELSE context_source END,
  context_tokens = COALESCE(context_tokens, ?1),
  config_checked_at = ?2
WHERE key = ?3`
        )
        .bind(config.contextTokens, nowSec, row.key)
    );
  }
  await writeAll(db, configs);
  return result;
}
