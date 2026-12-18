/**
 * One pass over the model listings. OpenRouter and AnyRouter are read in
 * full, merged on lab plus normalized name, and a model none of the stored
 * rows already names is inserted. A listing that fails is skipped; the other
 * still writes. Only the last 21 days are considered, so a run does not
 * replay the whole catalog.
 */

import { fetchAnyRouterCatalog } from "./anyrouter.js";
import {
  anyRouterReleaseFacts,
  type ModelReleaseFacts,
  openRouterReleaseFacts,
  preferredModelName,
} from "./facts.js";
import { modelIdentity } from "./lines.js";
import { fetchOpenRouterCatalog } from "./model-specs.js";
import { HISTORY_BATCH_MAX, writeModelReleases } from "./store.js";

export const DISCOVER_WINDOW_SEC = 21 * 86400;

function rank(key: string): number {
  if (key.startsWith("hf:")) return 0;
  if (key.startsWith("openrouter:")) return 1;
  if (key.startsWith("anyrouter:")) return 2;
  return 3;
}

function fill(
  primary: ModelReleaseFacts,
  other: ModelReleaseFacts
): ModelReleaseFacts {
  return {
    ...primary,
    name: preferredModelName(primary.name, other.name),
    releasedAt: Math.min(primary.releasedAt, other.releasedAt),
    weightsUrl: primary.weightsUrl ?? other.weightsUrl,
    apiUrl: primary.apiUrl ?? other.apiUrl,
    contextTokens: primary.contextTokens ?? other.contextTokens,
    priceInPerM: primary.priceInPerM ?? other.priceInPerM,
    priceOutPerM: primary.priceOutPerM ?? other.priceOutPerM,
    task: primary.task ?? other.task,
    sourceUrl: primary.sourceUrl ?? other.sourceUrl,
    description: primary.description ?? other.description,
    reasoning: primary.reasoning ?? other.reasoning,
  };
}

/** One fact per lab and normalized name. A Hugging Face or OpenRouter key
 *  wins over an AnyRouter-only key. The earlier date is kept. */
export function mergeDiscovered(
  groups: readonly (readonly ModelReleaseFacts[])[]
): ModelReleaseFacts[] {
  const byId = new Map<string, ModelReleaseFacts>();
  for (const facts of groups.flat()) {
    const id = modelIdentity(facts.org, facts.name);
    const kept = byId.get(id);
    if (!kept) {
      byId.set(id, facts);
      continue;
    }
    const primary = rank(facts.key) < rank(kept.key) ? facts : kept;
    const other = primary === facts ? kept : facts;
    byId.set(id, fill(primary, other));
  }
  return [...byId.values()];
}

/** Facts whose lab and name are not already stored, and whose date is inside
 *  the window. */
export function unseenModels(
  facts: readonly ModelReleaseFacts[],
  stored: readonly { key: string; org: string; name: string }[],
  nowSec: number,
  windowSec = DISCOVER_WINDOW_SEC
): ModelReleaseFacts[] {
  const keys = new Set(stored.map((row) => row.key));
  const ids = new Set(stored.map((row) => modelIdentity(row.org, row.name)));
  const since = nowSec - windowSec;
  const out: ModelReleaseFacts[] = [];
  for (const fact of facts) {
    if (fact.releasedAt < since) continue;
    const id = modelIdentity(fact.org, fact.name);
    if (keys.has(fact.key) || ids.has(id)) continue;
    keys.add(fact.key);
    ids.add(id);
    out.push(fact);
  }
  return out;
}

async function listed(
  label: string,
  load: () => Promise<Record<string, unknown>[]>,
  toFacts: (entry: Record<string, unknown>) => ModelReleaseFacts | null
): Promise<ModelReleaseFacts[]> {
  try {
    return (await load()).flatMap((entry) => {
      const facts = toFacts(entry);
      return facts ? [facts] : [];
    });
  } catch (error) {
    console.warn(
      `model-discover ${label}:`,
      error instanceof Error ? error.message : error
    );
    return [];
  }
}

const PROFILE_UPDATE_SQL = `UPDATE model_releases
SET description = COALESCE(description, ?),
    reasoning = COALESCE(reasoning, ?)
WHERE key = ?
  AND ((description IS NULL AND ? IS NOT NULL) OR (reasoning IS NULL AND ? IS NOT NULL))`;

/** Fills a blank description or reasoning level on a row the listings name.
 *  A value already stored is left as it is. Returns how many rows changed. */
export async function applyListingProfiles(
  db: D1Database,
  facts: readonly ModelReleaseFacts[]
): Promise<number> {
  const pending = facts.filter((fact) => fact.description || fact.reasoning);
  let changed = 0;
  for (let i = 0; i < pending.length; i += HISTORY_BATCH_MAX) {
    const batch = pending.slice(i, i + HISTORY_BATCH_MAX);
    const results = await db.batch(
      batch.map((fact) =>
        db
          .prepare(PROFILE_UPDATE_SQL)
          .bind(
            fact.description,
            fact.reasoning,
            fact.key,
            fact.description,
            fact.reasoning
          )
      )
    );
    for (const result of results) changed += result.meta?.changes ?? 0;
  }
  return changed;
}

/** Inserts models the listings name that this database does not, and fills
 *  description and reasoning on rows those listings already match. */
export async function discoverNewModels(
  db: D1Database,
  nowSec: number,
  fetcher: typeof fetch = fetch
): Promise<{ inserted: number; profiled: number }> {
  const [openrouter, anyrouter] = await Promise.all([
    listed(
      "openrouter",
      () => fetchOpenRouterCatalog(fetcher),
      openRouterReleaseFacts
    ),
    listed(
      "anyrouter",
      () => fetchAnyRouterCatalog(fetcher),
      anyRouterReleaseFacts
    ),
  ]);
  if (openrouter.length === 0 && anyrouter.length === 0) {
    return { inserted: 0, profiled: 0 };
  }
  const merged = mergeDiscovered([openrouter, anyrouter]);
  const { results } = await db
    .prepare("SELECT key, org, name FROM model_releases")
    .all<{ key: string; org: string; name: string }>();
  const fresh = unseenModels(merged, results ?? [], nowSec);
  for (let i = 0; i < fresh.length; i += HISTORY_BATCH_MAX) {
    await writeModelReleases(db, fresh.slice(i, i + HISTORY_BATCH_MAX), nowSec);
  }
  const profiled = await applyListingProfiles(db, merged);
  return { inserted: fresh.length, profiled };
}
