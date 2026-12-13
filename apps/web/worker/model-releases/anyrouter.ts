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

const CATALOG_URL = "https://anyrouter.dev/api/v1/models";
const MODEL_PAGE = "https://anyrouter.dev/model/";
const OPENROUTER_PAGE = "https://openrouter.ai/";
const KEY_PREFIX = "openrouter:";
const FETCH_TIMEOUT_MS = 15_000;
/** Statements per D1 batch. */
const UPDATE_BATCH = 100;

/** `https://anyrouter.dev/model/openai/gpt-6.3-astra` for an id; null with no id. */
export function anyRouterUrl(id: string | null): string | null {
  if (!id) return null;
  return MODEL_PAGE + id.split("/").map(encodeURIComponent).join("/");
}

/**
 * The model ids AnyRouter lists. Throws on a failed request or a body that
 * is not a non-empty list, so an outage or a changed shape is never stored
 * as "AnyRouter lists nothing".
 */
export async function fetchAnyRouterIds(
  fetcher: typeof fetch = fetch
): Promise<string[]> {
  const res = await fetcher(CATALOG_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json", "User-Agent": SOURCE_USER_AGENT },
  });
  if (!res.ok) throw new Error(`anyrouter catalog returned ${res.status}`);
  const body = (await res.json()) as { data?: unknown };
  const ids = (Array.isArray(body.data) ? body.data : []).flatMap((m) => {
    const id = (m as { id?: unknown } | null)?.id;
    return typeof id === "string" && id ? [id] : [];
  });
  if (ids.length === 0) throw new Error("anyrouter catalog lists no model");
  return ids;
}

/** The OpenRouter id of a stored model: from its key, else from its OpenRouter page. */
export function openRouterIdOf(row: {
  key: string;
  api_url: string | null;
}): string | null {
  if (row.key.startsWith(KEY_PREFIX)) return row.key.slice(KEY_PREFIX.length);
  if (row.api_url?.startsWith(OPENROUTER_PAGE))
    return row.api_url.slice(OPENROUTER_PAGE.length) || null;
  return null;
}

/** Matches an OpenRouter id to the catalog's own spelling of it: exact, then lowercase. */
export function anyRouterMatcher(
  ids: readonly string[]
): (openRouterId: string | null) => string | null {
  const exact = new Set(ids);
  const lower = new Map<string, string>();
  for (const id of ids)
    if (!lower.has(id.toLowerCase())) lower.set(id.toLowerCase(), id);
  return (openRouterId) => {
    if (!openRouterId) return null;
    if (exact.has(openRouterId)) return openRouterId;
    return lower.get(openRouterId.toLowerCase()) ?? null;
  };
}

export const ANYROUTER_CANDIDATES_SQL = `SELECT key, api_url, anyrouter_id
FROM model_releases
WHERE key LIKE 'openrouter:%' OR api_url LIKE 'https://openrouter.ai/%'`;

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
    ids = await fetchAnyRouterIds(fetcher);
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
    const id = match(openRouterIdOf(row));
    return id === row.anyrouter_id ? [] : [set.bind(id, row.key)];
  });
  for (let i = 0; i < changes.length; i += UPDATE_BATCH)
    await db.batch(changes.slice(i, i + UPDATE_BATCH));
  return changes.length;
}
