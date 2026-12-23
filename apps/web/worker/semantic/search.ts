import { sha256Hex } from "../hash.js";
import { hashIp } from "../rate-limit.js";
import type { Env } from "../types.js";
import { EMBEDDING_MODEL, semanticConfig } from "./config.js";
import { embedTexts, queryText, withTimeout } from "./embed.js";
import { reserveUsage } from "./usage.js";

const CACHE_SEC = 6 * 3600;
const MIN_CHARS = 3;
const MAX_CHARS = 200;
const TOP_K = 30;
const EMBED_TIMEOUT_MS = 1_500;
const QUERY_TIMEOUT_MS = 1_500;

export function normalizeQuery(q: string | null | undefined): string | null {
  const text = (q ?? "")
    .normalize("NFC")
    .replace(/^[\s#]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return text.length >= MIN_CHARS && text.length <= MAX_CHARS ? text : null;
}

/**
 * Ids of stories whose meaning is close to the search, for `getFeed` to add to
 * its LIKE matches. Returns [] for every refusal and failure, so a search
 * never does worse than LIKE. In order: a repeated search is answered from D1,
 * then the per-IP limiter, then the day's caps, then the paid calls.
 */
export async function semanticSearchIds(
  env: Env | null | undefined,
  q: string | null | undefined,
  ip: string | null | undefined,
  nowMs: number = Date.now()
): Promise<string[]> {
  if (!env?.DB || !env.AI || !env.STORY_VECTORS) return [];
  const config = semanticConfig(env);
  const query = normalizeQuery(q);
  if (!config.search || !query) return [];
  const nowSec = Math.floor(nowMs / 1000);
  try {
    const key = await sha256Hex(
      `${EMBEDDING_MODEL}|${config.searchMin}|${query}`
    );
    const cached = await env.DB.prepare(
      "SELECT ids FROM semantic_searches WHERE query_hash = ? AND created_at > ?"
    )
      .bind(key, nowSec - CACHE_SEC)
      .first<{ ids: string }>();
    if (cached) return JSON.parse(cached.ids) as string[];

    if (env.SEARCH_LIMITER) {
      const caller = await hashIp(ip || "unknown");
      if (!(await env.SEARCH_LIMITER.limit({ key: caller })).success) return [];
    }
    const caps = [
      ["search", config.dailySearches],
      ["texts", config.dailyTexts],
      ["queries", config.dailyQueries],
    ] as const;
    for (const [kind, cap] of caps) {
      if (!(await reserveUsage(env.DB, kind, 1, cap, nowMs))) return [];
    }

    const [vector] = await embedTexts(
      env,
      [queryText(query)],
      EMBED_TIMEOUT_MS
    );
    const { matches } = await withTimeout(
      env.STORY_VECTORS.query(vector, { topK: TOP_K, returnValues: true }),
      QUERY_TIMEOUT_MS,
      "vector query"
    );
    const ids = matches
      .filter((m) => m.score >= config.searchMin)
      .map((m) => m.id);
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM semantic_searches WHERE created_at <= ?"
      ).bind(nowSec - CACHE_SEC),
      env.DB.prepare(
        "INSERT OR REPLACE INTO semantic_searches (query_hash, ids, created_at) VALUES (?, ?, ?)"
      ).bind(key, JSON.stringify(ids), nowSec),
    ]);
    return ids;
  } catch (error) {
    // The message only: an error may quote the request, and so the search.
    console.error(
      JSON.stringify({
        event: "semantic_search.failed",
        error: error instanceof Error ? error.name : "unknown",
      })
    );
    return [];
  }
}
