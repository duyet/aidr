import type { FetchedItem } from "../sources/types.js";
import { type ModelReleaseFacts, modelFamily } from "./facts.js";

/**
 * First writer keeps the name, family and org, so a listing never renames a
 * model readers have seen. The earliest date wins (weights usually land
 * before an API listing). A spec from this run replaces a stored one, since
 * prices and context windows change; a spec this run lacks keeps the stored
 * value. Running it twice with the same facts leaves the same row.
 */
export const UPSERT_MODEL_RELEASE_SQL = `INSERT INTO model_releases (
  key, name, family, org, released_at, weights_url, api_url, license, params,
  context_tokens, price_in_per_m, price_out_per_m, task, first_seen_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(key) DO UPDATE SET
  released_at = MIN(model_releases.released_at, excluded.released_at),
  weights_url = COALESCE(model_releases.weights_url, excluded.weights_url),
  api_url = COALESCE(model_releases.api_url, excluded.api_url),
  license = COALESCE(excluded.license, model_releases.license),
  params = COALESCE(excluded.params, model_releases.params),
  context_tokens = COALESCE(excluded.context_tokens, model_releases.context_tokens),
  price_in_per_m = COALESCE(excluded.price_in_per_m, model_releases.price_in_per_m),
  price_out_per_m = COALESCE(excluded.price_out_per_m, model_releases.price_out_per_m),
  task = COALESCE(model_releases.task, excluded.task),
  updated_at = excluded.updated_at`;

/** Every model fact this run's fetched items carry, one per item. */
export function releaseFactsOf(
  fetched: readonly { items: readonly FetchedItem[] }[]
): ModelReleaseFacts[] {
  return fetched.flatMap(({ items }) =>
    items.flatMap((item) => (item.modelRelease ? [item.modelRelease] : []))
  );
}

export function modelReleaseBindArgs(
  facts: ModelReleaseFacts,
  nowSec: number
): unknown[] {
  return [
    facts.key,
    facts.name,
    modelFamily(facts.name),
    facts.org,
    facts.releasedAt,
    facts.weightsUrl,
    facts.apiUrl,
    facts.license,
    facts.params === null ? null : Math.round(facts.params),
    facts.contextTokens === null ? null : Math.round(facts.contextTokens),
    facts.priceInPerM,
    facts.priceOutPerM,
    facts.task,
    nowSec,
    nowSec,
  ];
}

/** A release's tags citing a paper (ALGORITHM.md §10e "Paper catalog"). */
export const LINK_MODEL_SQL =
  "INSERT OR IGNORE INTO paper_models (paper_id, model_key) VALUES (?, ?)";

/** One D1 batch for the run. Returns how many facts were written. */
export async function writeModelReleases(
  db: D1Database,
  facts: readonly ModelReleaseFacts[],
  nowSec: number
): Promise<number> {
  if (facts.length === 0) return 0;
  const stmt = db.prepare(UPSERT_MODEL_RELEASE_SQL);
  const link = db.prepare(LINK_MODEL_SQL);
  await db.batch([
    ...facts.map((f) => stmt.bind(...modelReleaseBindArgs(f, nowSec))),
    ...facts.flatMap((f) =>
      f.paperIds.map((paperId) => link.bind(paperId, f.key))
    ),
  ]);
  return facts.length;
}
