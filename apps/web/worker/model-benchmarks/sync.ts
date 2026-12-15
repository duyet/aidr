/**
 * The model-benchmarks ingest step. Leaderboard sources (Epoch AI, and
 * Artificial Analysis when AA_API_KEY is set) are pulled into D1 and served
 * from there; no request of ours reads a source live.
 *
 *   1. A source is downloaded when it was last fetched 23 hours ago or more
 *      (the first run after a deploy has no record, so it downloads at once).
 *      Its rows go to `benchmark_source_rows` as a diff: only a row that is
 *      new, changed or gone is written.
 *   2. Every run, matched or not, `benchmark_source_rows` is matched to
 *      `model_releases` and `model_benchmarks` is brought to the same diff.
 *      A model that appears later is matched on the next run with no refetch.
 *   3. The download is stamped last, so a crash anywhere repeats the work and
 *      converges to the same rows.
 *
 * A rerun over the same data writes no row. A failed or empty download keeps
 * what is stored and is reported, never stored as "no scores".
 */
import {
  HISTORY_BATCH_MAX,
  writeModelReleases,
} from "../model-releases/store.js";
import { SOURCE_USER_AGENT } from "../sources/http.js";
import {
  AA_RETIRED_BENCHMARKS,
  type AaModelListing,
  fetchAaCatalog,
  unmatchedAaFacts,
} from "./aa.js";
import { type MatchableModel, modelMatcher } from "./match.js";
import {
  BENCHMARKS,
  type BenchmarkDef,
  beats,
  EPOCH_ZIP_URL,
} from "./registry.js";
import { epochSourceRows, type SourceRow, unzipEpoch } from "./source-rows.js";

type Source = SourceRow["source"];

/** A source is downloaded again after this long: daily, with room for a run to start late. */
export const REFRESH_SEC = 23 * 3600;
/** Statements per D1 batch. */
const BATCH = 100;
const FETCH_TIMEOUT_MS = 30_000;

export interface BenchmarkSyncResult {
  /** Sources downloaded this run. */
  fetched: Source[];
  /** Rows written to `benchmark_source_rows` and `model_benchmarks`. */
  written: number;
  /** Stored models with at least one leaderboard score. */
  matchedModels: number;
  /** Source models (as a source names them) that match no stored model. */
  unmatchedModels: number;
  /** One line per source that failed; the stored rows were kept. */
  failed: string[];
}

interface StoredRow {
  source: Source;
  benchmark: string;
  source_model: string;
  source_org: string;
  value: number;
  as_of: string;
  url: string | null;
  variant: string;
  cost: number | null;
  matches: number;
}

interface StoredScore {
  release_id: string;
  benchmark: string;
  source: Source;
  value: number;
  as_of: string;
  url: string | null;
  source_model: string | null;
  cost: number | null;
}

const rawKey = (r: {
  source: string;
  benchmark: string;
  source_model: string;
  source_org: string;
}) => `${r.source}\n${r.benchmark}\n${r.source_model}\n${r.source_org}`;

const scoreKey = (r: {
  release_id: string;
  benchmark: string;
  source: string;
}) => `${r.release_id}\n${r.benchmark}\n${r.source}`;

export const UPSERT_SOURCE_ROW_SQL = `INSERT INTO benchmark_source_rows
  (source, benchmark, source_model, source_org, value, as_of, url, variant, cost)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(source, benchmark, source_model, source_org) DO UPDATE SET
  value = excluded.value, as_of = excluded.as_of, url = excluded.url,
  variant = excluded.variant, cost = excluded.cost`;
const DELETE_SOURCE_ROW_SQL =
  "DELETE FROM benchmark_source_rows WHERE source = ? AND benchmark = ? AND source_model = ? AND source_org = ?";
const SET_MATCHES_SQL =
  "UPDATE benchmark_source_rows SET matches = ? WHERE source = ? AND benchmark = ? AND source_model = ? AND source_org = ?";
const UPSERT_SCORE_SQL = `INSERT INTO model_benchmarks
  (release_id, benchmark, source, value, as_of, url, source_model, cost)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(release_id, benchmark, source) DO UPDATE SET
  value = excluded.value, as_of = excluded.as_of, url = excluded.url,
  source_model = excluded.source_model, cost = excluded.cost`;
const DELETE_SCORE_SQL =
  "DELETE FROM model_benchmarks WHERE release_id = ? AND benchmark = ? AND source = ?";

async function runBatches(
  db: D1Database,
  statements: D1PreparedStatement[]
): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH)
    await db.batch(statements.slice(i, i + BATCH));
}

async function fetchEpoch(
  fetcher: typeof fetch
): Promise<{ rows: SourceRow[]; read: Set<string> }> {
  const res = await fetcher(EPOCH_ZIP_URL, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "User-Agent": SOURCE_USER_AGENT },
  });
  if (!res.ok) throw new Error(`epoch benchmark zip returned ${res.status}`);
  const { rows, read } = epochSourceRows(
    unzipEpoch(new Uint8Array(await res.arrayBuffer()))
  );
  if (rows.length === 0) throw new Error("epoch benchmark zip holds no score");
  return { rows, read: new Set(read) };
}

/**
 * Brings `benchmark_source_rows` of one source to `rows`. A benchmark the
 * download did not contain (`read`) keeps its stored rows, so a zip that
 * lacks one file cannot erase it. Returns the rows written.
 */
export async function reconcileSourceRows(
  db: D1Database,
  source: Source,
  rows: readonly SourceRow[],
  read: ReadonlySet<string>
): Promise<number> {
  const { results } = await db
    .prepare(
      "SELECT source, benchmark, source_model, source_org, value, as_of, url, variant, cost, matches FROM benchmark_source_rows WHERE source = ?"
    )
    .bind(source)
    .all<StoredRow>();
  const stored = new Map((results ?? []).map((r) => [rawKey(r), r]));
  const upsert = db.prepare(UPSERT_SOURCE_ROW_SQL);
  const del = db.prepare(DELETE_SOURCE_ROW_SQL);
  const changes: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = rawKey({
      source,
      benchmark: r.benchmark,
      source_model: r.sourceModel,
      source_org: r.sourceOrg,
    });
    seen.add(k);
    const old = stored.get(k);
    if (
      old &&
      old.value === r.value &&
      old.as_of === r.asOf &&
      old.url === r.url &&
      old.variant === r.variant &&
      old.cost === r.cost
    )
      continue;
    changes.push(
      upsert.bind(
        source,
        r.benchmark,
        r.sourceModel,
        r.sourceOrg,
        r.value,
        r.asOf,
        r.url,
        r.variant,
        r.cost
      )
    );
  }
  const registry = new Set(BENCHMARKS.map((b) => b.id));
  for (const [k, old] of stored) {
    if (seen.has(k)) continue;
    if (read.has(old.benchmark) || !registry.has(old.benchmark))
      changes.push(
        del.bind(source, old.benchmark, old.source_model, old.source_org)
      );
  }
  await runBatches(db, changes);
  return changes.length;
}

export interface DesiredScore {
  release_id: string;
  benchmark: string;
  source: Source;
  value: number;
  as_of: string;
  url: string | null;
  source_model: string;
  cost: number | null;
}

/**
 * The score each stored model shows for each benchmark and leaderboard
 * source: of the source rows that match it (the same model under several
 * settings or names), the best by the benchmark's direction, a tie going to
 * the smaller source model name so a rerun picks the same row. Also the
 * number of models each source row matched.
 */
export function desiredScores(
  rows: readonly StoredRow[],
  models: readonly MatchableModel[]
): { scores: Map<string, DesiredScore>; matches: Map<string, number> } {
  const match = modelMatcher(models);
  const defs = new Map<string, BenchmarkDef>(BENCHMARKS.map((b) => [b.id, b]));
  const scores = new Map<string, DesiredScore>();
  const matches = new Map<string, number>();
  for (const row of rows) {
    const def = defs.get(row.benchmark);
    const keys = match(row.source_org, row.source_model);
    matches.set(rawKey(row), keys.length);
    if (!def) continue;
    for (const release_id of keys) {
      const k = scoreKey({
        release_id,
        benchmark: row.benchmark,
        source: row.source,
      });
      const kept = scores.get(k);
      if (
        !kept ||
        beats(def, row.value, kept.value) ||
        (row.value === kept.value && row.source_model < kept.source_model)
      )
        scores.set(k, {
          release_id,
          benchmark: row.benchmark,
          source: row.source,
          value: row.value,
          as_of: row.as_of,
          url: row.url,
          source_model: row.source_model,
          cost: row.cost,
        });
    }
  }
  return { scores, matches };
}

/**
 * Matches every stored source row to a stored model and brings
 * `model_benchmarks` (the leaderboard sources only; card scores are written
 * with the model) and each row's `matches` to that. Returns the rows written
 * and the audit numbers.
 */
export async function rematchScores(db: D1Database): Promise<{
  written: number;
  matchedModels: number;
  unmatchedModels: number;
}> {
  const [models, raw, scores] = await Promise.all([
    db
      .prepare("SELECT key, org, name FROM model_releases")
      .all<MatchableModel>(),
    db
      .prepare(
        "SELECT source, benchmark, source_model, source_org, value, as_of, url, variant, cost, matches FROM benchmark_source_rows"
      )
      .all<StoredRow>(),
    db
      .prepare(
        "SELECT release_id, benchmark, source, value, as_of, url, source_model, cost FROM model_benchmarks WHERE source != 'card'"
      )
      .all<StoredScore>(),
  ]);
  const rawRows = raw.results ?? [];
  const desired = desiredScores(rawRows, models.results ?? []);
  const storedScores = new Map(
    (scores.results ?? []).map((s) => [scoreKey(s), s])
  );
  const upsert = db.prepare(UPSERT_SCORE_SQL);
  const del = db.prepare(DELETE_SCORE_SQL);
  const setMatches = db.prepare(SET_MATCHES_SQL);
  const changes: D1PreparedStatement[] = [];
  for (const [k, d] of desired.scores) {
    const old = storedScores.get(k);
    if (
      old &&
      old.value === d.value &&
      old.as_of === d.as_of &&
      old.url === d.url &&
      old.source_model === d.source_model &&
      old.cost === d.cost
    )
      continue;
    changes.push(
      upsert.bind(
        d.release_id,
        d.benchmark,
        d.source,
        d.value,
        d.as_of,
        d.url,
        d.source_model,
        d.cost
      )
    );
  }
  for (const [k, old] of storedScores)
    if (!desired.scores.has(k))
      changes.push(del.bind(old.release_id, old.benchmark, old.source));
  for (const row of rawRows) {
    const n = desired.matches.get(rawKey(row)) ?? 0;
    if (n !== row.matches)
      changes.push(
        setMatches.bind(
          n,
          row.source,
          row.benchmark,
          row.source_model,
          row.source_org
        )
      );
  }
  await runBatches(db, changes);
  const unmatched = new Set(
    rawRows
      .filter((r) => !desired.matches.get(rawKey(r)))
      .map((r) => `${r.source}\n${r.source_model}\n${r.source_org}`)
  );
  const matched = new Set(
    [...desired.scores.values()].map((s) => s.release_id)
  );
  return {
    written: changes.length,
    matchedModels: matched.size,
    unmatchedModels: unmatched.size,
  };
}

export interface BenchmarkSyncOptions {
  nowSec: number;
  /** The AA_API_KEY secret; unset or empty leaves Artificial Analysis off. */
  aaKey?: string;
  fetcher?: typeof fetch;
}

/** The step. Throws only on a D1 failure; a source that cannot be read is in `failed`. */
export async function syncModelBenchmarks(
  db: D1Database,
  opts: BenchmarkSyncOptions
): Promise<BenchmarkSyncResult> {
  const fetcher = opts.fetcher ?? fetch;
  const { results } = await db
    .prepare("SELECT source, fetched_at FROM benchmark_sync")
    .all<{ source: Source; fetched_at: number }>();
  const last = new Map((results ?? []).map((r) => [r.source, r.fetched_at]));
  const due = (source: Source) =>
    opts.nowSec - (last.get(source) ?? 0) >= REFRESH_SEC;
  const result: BenchmarkSyncResult = {
    fetched: [],
    written: 0,
    matchedModels: 0,
    unmatchedModels: 0,
    failed: [],
  };
  const downloaded: { source: Source; rows: number }[] = [];
  const attempts: [
    Source,
    () => Promise<{
      rows: SourceRow[];
      read: Set<string>;
      models?: AaModelListing[];
    } | null>,
  ][] = [
    ["epoch", () => fetchEpoch(fetcher)],
    [
      "aa",
      async () => {
        const catalog = await fetchAaCatalog(opts.aaKey, fetcher);
        if (!catalog) return null;
        if (catalog.rows.length === 0)
          throw new Error("artificial analysis lists no score");
        return {
          rows: catalog.rows,
          models: catalog.models,
          read: new Set<string>([
            ...BENCHMARKS.filter((b) => b.aa).map((b) => b.id),
            ...AA_RETIRED_BENCHMARKS,
          ]),
        };
      },
    ],
  ];
  for (const [source, download] of attempts) {
    if (!due(source)) continue;
    try {
      const got = await download();
      if (!got) continue;
      if (got.models?.length) {
        const stored = await db
          .prepare("SELECT key, org, name FROM model_releases")
          .all<MatchableModel>();
        const facts = unmatchedAaFacts(got.models, stored.results ?? []);
        for (let i = 0; i < facts.length; i += HISTORY_BATCH_MAX)
          await writeModelReleases(
            db,
            facts.slice(i, i + HISTORY_BATCH_MAX),
            opts.nowSec
          );
      }
      result.written += await reconcileSourceRows(
        db,
        source,
        got.rows,
        got.read
      );
      result.fetched.push(source);
      downloaded.push({ source, rows: got.rows.length });
    } catch (error) {
      result.failed.push(
        `${source}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  const rematch = await rematchScores(db);
  result.written += rematch.written;
  result.matchedModels = rematch.matchedModels;
  result.unmatchedModels = rematch.unmatchedModels;
  const stamp = db.prepare(
    "INSERT INTO benchmark_sync (source, fetched_at, source_rows, matched_models, unmatched_models) VALUES (?, ?, ?, ?, ?) ON CONFLICT(source) DO UPDATE SET fetched_at = excluded.fetched_at, source_rows = excluded.source_rows, matched_models = excluded.matched_models, unmatched_models = excluded.unmatched_models"
  );
  if (downloaded.length)
    await db.batch(
      downloaded.map((d) =>
        stamp.bind(
          d.source,
          opts.nowSec,
          d.rows,
          rematch.matchedModels,
          rematch.unmatchedModels
        )
      )
    );
  return result;
}
