import type { FetchedItem } from "../sources/types.js";
import { type ModelReleaseFacts, modelFamily } from "./facts.js";
import { isFlagship, modelIdentity } from "./lines.js";

export const UPSERT_MODEL_RELEASE_SQL = `INSERT INTO model_releases (
  key, name, family, org, released_at, weights_url, api_url, license, params,
  context_tokens, price_in_per_m, price_out_per_m, task, first_seen_at, updated_at,
  source_url, open_weights, base_model, notable, flagship, description, reasoning
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
  source_url = COALESCE(model_releases.source_url, excluded.source_url),
  open_weights = COALESCE(excluded.open_weights, model_releases.open_weights),
  base_model = COALESCE(model_releases.base_model, excluded.base_model),
  notable = MAX(model_releases.notable, excluded.notable),
  flagship = MAX(model_releases.flagship, excluded.flagship),
  description = COALESCE(excluded.description, model_releases.description),
  reasoning = COALESCE(excluded.reasoning, model_releases.reasoning),
  updated_at = excluded.updated_at`;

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
    facts.sourceUrl,
    facts.openWeights === null ? null : facts.openWeights ? 1 : 0,
    facts.baseModel,
    facts.notable ? 1 : 0,
    isFlagship(facts) ? 1 : 0,
    facts.description,
    facts.reasoning,
  ];
}

/**
 * A card's score for a registry benchmark. A later run with results replaces
 * the stored ones, a run without keeps them; the WHERE leaves an unchanged row
 * unwritten, so a replayed step costs no write.
 */
export const UPSERT_CARD_SCORE_SQL = `INSERT INTO model_benchmarks (release_id, benchmark, source, value, as_of, url)
VALUES (?, ?, 'card', ?, ?, ?)
ON CONFLICT(release_id, benchmark, source) DO UPDATE SET
  value = excluded.value, as_of = excluded.as_of, url = excluded.url
WHERE model_benchmarks.value IS NOT excluded.value
  OR model_benchmarks.as_of IS NOT excluded.as_of
  OR model_benchmarks.url IS NOT excluded.url`;

/** Binds of `UPSERT_CARD_SCORE_SQL`, one per card result. The score is as of
 *  the release day (the card's date is not stored) and links the card. */
export function cardScoreBindArgs(facts: ModelReleaseFacts): unknown[][] {
  const asOf = new Date(facts.releasedAt * 1000).toISOString().slice(0, 10);
  return facts.benchmarks.map((b) => [
    facts.key,
    b.benchmark,
    b.value,
    asOf,
    facts.weightsUrl,
  ]);
}

export const LINK_MODEL_SQL =
  "INSERT OR IGNORE INTO paper_models (paper_id, model_key) VALUES (?, ?)";

export async function writeModelReleases(
  db: D1Database,
  facts: readonly ModelReleaseFacts[],
  nowSec: number
): Promise<number> {
  if (facts.length === 0) return 0;
  const stmt = db.prepare(UPSERT_MODEL_RELEASE_SQL);
  const link = db.prepare(LINK_MODEL_SQL);
  const card = db.prepare(UPSERT_CARD_SCORE_SQL);
  await db.batch([
    ...facts.map((f) => stmt.bind(...modelReleaseBindArgs(f, nowSec))),
    ...facts.flatMap((f) =>
      cardScoreBindArgs(f).map((args) => card.bind(...args))
    ),
    ...facts.flatMap((f) =>
      f.paperIds.map((paperId) => link.bind(paperId, f.key))
    ),
  ]);
  return facts.length;
}

/** Facts per `POST /api/admin/models/backfill` call: one D1 batch. */
export const HISTORY_BATCH_MAX = 100;

export interface ModelHistoryResult {
  received: number;
  /** Rows written under their own key. */
  inserted: number;
  /** Rows folded into a stored model with another key (same lab and name). */
  merged: number;
}

/**
 * Upsert history facts. A fact whose lab and name (`modelIdentity`) match a
 * stored model under another key is written under that key, so the
 * history and the listings keep one row per model; the upsert keeps the
 * earliest date and never lowers `notable` or `flagship`. Idempotent: a
 * rerun writes the same values to the same keys.
 */
export async function writeModelHistory(
  db: D1Database,
  facts: readonly ModelReleaseFacts[],
  nowSec: number
): Promise<ModelHistoryResult> {
  const { results } = await db
    .prepare("SELECT key, org, name FROM model_releases")
    .all<{ key: string; org: string; name: string }>();
  const keyByIdentity = new Map<string, string>();
  const stored = new Set<string>();
  for (const row of results ?? []) {
    stored.add(row.key);
    const id = modelIdentity(row.org, row.name);
    if (!keyByIdentity.has(id) || row.key.startsWith("hf:"))
      keyByIdentity.set(id, row.key);
  }
  let merged = 0;
  const rows = facts.map((f) => {
    if (stored.has(f.key)) return f;
    const known = keyByIdentity.get(modelIdentity(f.org, f.name));
    if (!known || known === f.key) return f;
    merged++;
    return { ...f, key: known };
  });
  await writeModelReleases(db, rows, nowSec);
  return { received: facts.length, inserted: rows.length - merged, merged };
}

export interface ModelReclassifyResult {
  scanned: number;
  changed: number;
  /** Pass as `after` for the next page; null when every row was read. */
  next: string | null;
}

/**
 * Recompute `flagship` from the stored org, name, base model and notability
 * for rows in key order after `after`, so an edit to the flagship table
 * reaches every stored row. Idempotent.
 */
export async function reclassifyModelReleases(
  db: D1Database,
  after: string,
  limit: number
): Promise<ModelReclassifyResult> {
  const { results } = await db
    .prepare(
      "SELECT key, org, name, base_model, notable, flagship FROM model_releases WHERE key > ? ORDER BY key LIMIT ?"
    )
    .bind(after, limit)
    .all<{
      key: string;
      org: string;
      name: string;
      base_model: string | null;
      notable: number;
      flagship: number;
    }>();
  const rows = results ?? [];
  const update = db.prepare(
    "UPDATE model_releases SET flagship = ? WHERE key = ?"
  );
  const changes = rows.flatMap((row) => {
    const flagship = isFlagship({
      org: row.org,
      name: row.name,
      baseModel: row.base_model,
      notable: row.notable === 1,
    })
      ? 1
      : 0;
    return flagship === row.flagship ? [] : [update.bind(flagship, row.key)];
  });
  if (changes.length) await db.batch(changes);
  return {
    scanned: rows.length,
    changed: changes.length,
    next: rows.length === limit ? rows[rows.length - 1].key : null,
  };
}
