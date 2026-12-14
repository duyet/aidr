/**
 * The AnyRouter page of a model. AnyRouter's public catalog
 * (`GET /api/v1/models`) lists models under OpenRouter's own ids, so a
 * stored model whose OpenRouter id (the part of `openrouter:<id>` after the
 * colon, or the path of its `openrouter.ai` page) is in the catalog gets
 * that id in `anyrouter_id`. The match is exact, then lowercase; there is no
 * fuzzy matching. It runs in the ingest step, once per run, so an app request
 * never reaches AnyRouter. A failed fetch writes nothing and keeps what is stored.
 */
import { SOURCE_USER_AGENT } from "../sources/http.js";

export { anyRouterUrl } from "./anyrouter-url.js";

const CATALOG_URL = "https://anyrouter.dev/api/v1/models";
const OPENROUTER_PAGE = "https://openrouter.ai/";
const KEY_PREFIX = "openrouter:";
const FETCH_TIMEOUT_MS = 15_000;
/** Statements per D1 batch. */
const UPDATE_BATCH = 100;

/** A catalog entry with its id. */
export interface CatalogEntry {
  id: string;
  [field: string]: unknown;
}

/**
 * The models AnyRouter lists. Throws on a failed request or a body that
 * is not a non-empty list, so an outage or a changed shape is never stored
 * as "AnyRouter lists nothing".
 */
export async function fetchAnyRouterCatalog(
  fetcher: typeof fetch = fetch
): Promise<CatalogEntry[]> {
  const res = await fetcher(CATALOG_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json", "User-Agent": SOURCE_USER_AGENT },
  });
  if (!res.ok) throw new Error(`anyrouter catalog returned ${res.status}`);
  const body = (await res.json()) as { data?: unknown };
  const entries = (Array.isArray(body.data) ? body.data : []).flatMap((m) => {
    const id = (m as { id?: unknown } | null)?.id;
    return typeof id === "string" && id ? [m as CatalogEntry] : [];
  });
  if (entries.length === 0) throw new Error("anyrouter catalog lists no model");
  return entries;
}

/**
 * The id to look up in AnyRouter's catalog: the OpenRouter id of an
 * `openrouter:` key, else the path of the model's OpenRouter page, else the
 * `org/name` of an `hf:` or `epoch:` key (Epoch AI squashes it, as in
 * `google/gemini4neon`, which the matcher's squashed step reads).
 */
export function catalogIdOf(row: {
  key: string;
  api_url: string | null;
}): string | null {
  if (row.key.startsWith(KEY_PREFIX)) return row.key.slice(KEY_PREFIX.length);
  if (row.api_url?.startsWith(OPENROUTER_PAGE))
    return row.api_url.slice(OPENROUTER_PAGE.length) || null;
  const own = /^(?:hf|epoch):([^/]+\/.+)$/.exec(row.key);
  return own ? own[1] : null;
}

/** `google/gemini-4-neon` and `google/gemini4neon` both read `google/gemini4neon`. */
const squash = (id: string) => id.toLowerCase().replace(/[^a-z0-9/]/g, "");

/**
 * Matches a stored id to the catalog's own spelling of it: exact, then
 * lowercase, then with punctuation dropped on both sides. The last step only
 * answers when one catalog id squashes to that form, so two models that differ
 * only by punctuation get no link rather than a wrong one. Org and name must
 * both match; there is no partial or fuzzy matching.
 */
export function anyRouterMatcher(
  ids: readonly string[]
): (storedId: string | null) => string | null {
  const exact = new Set(ids);
  const lower = new Map<string, string>();
  const squashed = new Map<string, string | null>();
  for (const id of ids) {
    if (!lower.has(id.toLowerCase())) lower.set(id.toLowerCase(), id);
    const key = squash(id);
    squashed.set(key, squashed.has(key) ? null : id);
  }
  return (storedId) => {
    if (!storedId) return null;
    if (exact.has(storedId)) return storedId;
    return (
      lower.get(storedId.toLowerCase()) ??
      squashed.get(squash(storedId)) ??
      null
    );
  };
}

export const ANYROUTER_CANDIDATES_SQL = `SELECT key, api_url, anyrouter_id
FROM model_releases
WHERE key LIKE 'openrouter:%' OR key LIKE 'hf:%' OR key LIKE 'epoch:%'
   OR api_url LIKE 'https://openrouter.ai/%'`;

export const SET_ANYROUTER_ID_SQL =
  "UPDATE model_releases SET anyrouter_id = ? WHERE key = ?";

/**
 * Sets `anyrouter_id` on every OpenRouter-listed model the catalog lists, and
 * clears it on one it no longer lists. Only changed rows are written, so a
 * rerun writes nothing. Returns how many rows changed. When the catalog
 * cannot be read it warns, writes nothing and returns 0, so the stored ids
 * stay and the run is not reported as a pipeline error (AnyRouter is optional).
 */
export async function resolveAnyRouter(
  db: D1Database,
  fetcher: typeof fetch = fetch
): Promise<number> {
  const { results } = await db.prepare(ANYROUTER_CANDIDATES_SQL).all<{
    key: string;
    api_url: string | null;
    anyrouter_id: string | null;
  }>();
  const rows = results ?? [];
  if (rows.length === 0) return 0;
  let ids: string[];
  try {
    ids = (await fetchAnyRouterCatalog(fetcher)).map((entry) => entry.id);
  } catch (error) {
    console.warn(
      "anyrouter-catalog:",
      error instanceof Error ? error.message : error
    );
    return 0;
  }
  const match = anyRouterMatcher(ids);
  const set = db.prepare(SET_ANYROUTER_ID_SQL);
  const changes = rows.flatMap((row) => {
    const id = match(catalogIdOf(row));
    return id === row.anyrouter_id ? [] : [set.bind(id, row.key)];
  });
  for (let i = 0; i < changes.length; i += UPDATE_BATCH)
    await db.batch(changes.slice(i, i + UPDATE_BATCH));
  return changes.length;
}
