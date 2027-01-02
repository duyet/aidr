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
import { labId, modelIdentity } from "../../worker/model-releases/lines.js";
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
  type ModelPageEntry,
  modelPageEntry,
  modelPageStories,
} from "./model-page";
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
  xPostsBetween,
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
  page: ModelPageEntry;
}

export async function getModelDetail(
  db: DbReader,
  key: string,
  lang: Lang
): Promise<ModelDetail | null> {
  const { results } = await db
    .prepare(
      "SELECT org, name, family, released_at FROM model_releases WHERE key = ?"
    )
    .bind(key)
    .all<{ org: string; name: string; family: string; released_at: number }>();
  const head = results?.[0];
  if (!head || !archiveDateOfSec(head.released_at)) return null;
  const identity = modelIdentity(head.org, head.name);
  const sameModel = (r: { org: string; name: string }) =>
    modelIdentity(r.org, r.name) === identity;
  const lab = labId(head.org);
  const orgs = (
    (
      await db
        .prepare("SELECT DISTINCT org FROM model_releases")
        .all<{ org: string }>()
    ).results ?? []
  )
    .map((r) => r.org)
    .filter((org) => labId(org) === lab);
  // The model's other settings and spellings can be dated on other days.
  const variants = (
    (
      await db
        .prepare(
          "SELECT org, name, released_at FROM model_releases WHERE org IN (SELECT value FROM json_each(?))"
        )
        .bind(JSON.stringify(orgs))
        .all<{ org: string; name: string; released_at: number }>()
    ).results ?? []
  ).filter(sameModel);
  const days = new Set(
    variants.flatMap((r) => archiveDateOfSec(r.released_at) ?? [])
  );
  // The release is the model's family from its organization on its day, plus
  // the rows of the same model on the other days.
  const criteria = { ...NO_CRITERIA, labs: [lab] };
  const headDay = archiveDateOfSec(head.released_at);
  const rows: ModelReleaseRow[] = [];
  for (const day of days) {
    const { start, end } = dayBoundsSec(day);
    const found = await db
      .prepare(modelReleasesSql("all", criteria))
      .bind(
        start,
        end,
        ...criteriaBinds(criteria, orgs),
        MODEL_RELEASES_ROW_LIMIT
      )
      .all<ModelReleaseRow>();
    rows.push(
      ...(found.results ?? []).filter(
        (r) => sameModel(r) || (day === headDay && r.family === head.family)
      )
    );
  }
  rows.sort(
    (a, b) => b.released_at - a.released_at || a.key.localeCompare(b.key)
  );
  const times = rows.map((r) => r.released_at);
  const [candidates, scores, xPosts] = await Promise.all([
    storiesBetween(db, rows, Math.min(...times), Math.max(...times)),
    loadScores(
      db,
      rows.map((r) => r.key)
    ),
    xPostsBetween(db, Math.min(...times), Math.max(...times)),
  ]);
  // A key folded into another row's entry resolves to that entry.
  const isModel = (org: string, m: ModelReleaseModel) =>
    m.key === key || modelIdentity(org, m.name) === identity;
  const release = groupModelReleases(
    rows,
    lang,
    candidates,
    scores,
    xPosts
  ).find((r) => r.models.some((m) => isModel(r.org, m)));
  const model = release?.models.find((m) => isModel(release.org, m));
  if (!release || !model) return null;
  return {
    ...benchmarkCatalog(),
    model,
    release,
    peers: await modelPeers(db, model, release),
    page: modelPageEntry(
      rows.filter(sameModel),
      new Set(scores.keys()),
      modelPageStories(candidates)
    ),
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
  // The board ranks each stored row; the model stands once, at its best.
  const identity = modelIdentity(release.org, model.name);
  const isSelf = (e: (typeof board.entries)[number]) =>
    modelIdentity(e.model.org, e.model.name) === identity;
  const own = board.entries.find(isSelf);
  const entries: ModelPeer[] = board.entries
    .filter((e, i) => e === own || (i < MODEL_PEERS_SHOWN && !isSelf(e)))
    .map((e) => ({
      rank: e.rank,
      model:
        e === own ? { ...e.model, key: model.key, name: model.name } : e.model,
      value: e.value,
      self: e === own,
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
