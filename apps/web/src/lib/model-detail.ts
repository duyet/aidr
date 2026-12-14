/**
 * One model's page (`/models/<source>/<id>`): the model, the release it
 * shipped in (its siblings, stories and scores, read by the listing's own
 * query so the two never disagree), and where it stands among its peers on
 * its first leaderboard benchmark. ALGORITHM.md, "Model releases".
 */
import type {
  BenchmarkDefinition,
  BenchmarkSource,
} from "../../worker/model-benchmarks/registry.js";
import { labId } from "../../worker/model-releases/lines.js";
import { LAB_NAMES } from "../../worker/model-releases/logos.js";
import { archiveDateOfSec, dayBoundsSec } from "./day-archive";
import type { DbReader } from "./db";
import { type LabColor, labColors } from "./lab-colors";
import {
  type BenchmarkCatalog,
  benchmarkCatalog,
  type ChartModel,
  getLeaderboard,
  LEADERBOARD_MAX,
  loadScores,
} from "./model-benchmarks";
import {
  criteriaBinds,
  groupModelReleases,
  MODEL_RELEASES_ROW_LIMIT,
  type ModelRelease,
  type ModelReleaseModel,
  type ModelReleaseRow,
  modelReleasesSql,
  NO_CRITERIA,
  storiesBetween,
} from "./model-releases";
import type { Lang } from "./types";

/** Leaders drawn above the model when it is not among them. */
export const MODEL_PEERS_SHOWN = 6;

export interface ModelPeer {
  /** Null when the model ranks below the leaderboard's longest page. */
  rank: number | null;
  model: ChartModel;
  value: number;
  self: boolean;
}

export interface ModelPeers {
  benchmark: BenchmarkDefinition;
  source: BenchmarkSource;
  /** Models with a score from `source`. */
  total: number;
  lab_colors: Record<string, LabColor>;
  entries: ModelPeer[];
}

export interface ModelDetail extends BenchmarkCatalog {
  model: ModelReleaseModel;
  release: ModelRelease;
  peers: ModelPeers | null;
}

export async function getModelDetail(
  db: DbReader,
  key: string,
  lang: Lang
): Promise<ModelDetail | null> {
  const { results } = await db
    .prepare(
      "SELECT org, family, released_at FROM model_releases WHERE key = ?"
    )
    .bind(key)
    .all<{ org: string; family: string; released_at: number }>();
  const head = results?.[0];
  const date = head ? archiveDateOfSec(head.released_at) : null;
  if (!head || !date) return null;
  const { start, end } = dayBoundsSec(date);
  // The release is the model's family from its organization on its day.
  const criteria = { ...NO_CRITERIA, labs: [labId(head.org)] };
  const rows = (
    (
      await db
        .prepare(modelReleasesSql("all", criteria))
        .bind(
          start,
          end,
          ...criteriaBinds(criteria, [head.org]),
          MODEL_RELEASES_ROW_LIMIT
        )
        .all<ModelReleaseRow>()
    ).results ?? []
  ).filter((r) => r.family === head.family);
  const times = rows.map((r) => r.released_at);
  const [candidates, scores] = await Promise.all([
    storiesBetween(db, rows, Math.min(...times), Math.max(...times)),
    loadScores(
      db,
      rows.map((r) => r.key)
    ),
  ]);
  const release = groupModelReleases(rows, lang, candidates, scores).find((r) =>
    r.models.some((m) => m.key === key)
  );
  const model = release?.models.find((m) => m.key === key);
  if (!release || !model) return null;
  return {
    ...benchmarkCatalog(),
    model,
    release,
    peers: await modelPeers(db, model, release),
  };
}

/**
 * The leaders of the model's first leaderboard benchmark, from the source
 * that gave the model its score, with the model itself in its place. Null
 * when it has no leaderboard score or nobody to stand next to.
 */
async function modelPeers(
  db: DbReader,
  model: ModelReleaseModel,
  release: ModelRelease
): Promise<ModelPeers | null> {
  const catalog = benchmarkCatalog().benchmark_defs;
  const score = model.scores.find(
    (s) => catalog.find((d) => d.id === s.benchmark)?.leaderboard
  );
  if (!score) return null;
  const board = await getLeaderboard(db, {
    benchmark: score.benchmark,
    source: score.source,
    limit: LEADERBOARD_MAX,
  });
  if (!board || board.source !== score.source) return null;
  const entries: ModelPeer[] = board.entries
    .filter((e, i) => i < MODEL_PEERS_SHOWN || e.model.key === model.key)
    .map((e) => ({
      rank: e.rank,
      model: e.model,
      value: e.value,
      self: e.model.key === model.key,
    }));
  if (!entries.some((e) => e.self)) {
    const lab = labId(release.org);
    entries.push({
      rank: null,
      model: {
        key: model.key,
        name: model.name,
        org: release.org,
        lab,
        lab_name: (LAB_NAMES as Record<string, string>)[lab] ?? release.org,
        logo: release.logo,
      },
      value: score.value,
      self: true,
    });
  }
  if (entries.length < 2) return null;
  return {
    benchmark: board.benchmark,
    source: board.source,
    total: board.total,
    lab_colors: labColors(entries.map((e) => e.model.lab)),
    entries,
  };
}
