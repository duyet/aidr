import { benchmarkDefinitions } from "../../worker/model-benchmarks/registry.js";
import { modelIdentity } from "../../worker/model-releases/lines.js";
import { archiveDateOfSec } from "./day-archive";
import type { DbReader } from "./db";
import { absoluteSiteUrl } from "./locale-url";
import { modelPageEntry, modelPageStories } from "./model-page";
import { modelPath } from "./model-path";
import { MODEL_RELEASES_SQL, type ModelReleaseRow } from "./model-releases";
import { paperPath, rankedPaperPath } from "./paper";
import { loadPaperPageIds } from "./paper-board-queries";
import { type SitemapUrl, sitemapLastmod } from "./sitemap";
import type { Lang } from "./types";

const LANGS: readonly Lang[] = ["vi", "en"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAPER_ID_RE = /^\d{4}\.\d{4,5}$/;
/** Well above the stored model rows, so every model is read. */
const MODEL_ROW_LIMIT = 20_000;

function bothLangs(path: string, rest: Omit<SitemapUrl, "loc">): SitemapUrl[] {
  return LANGS.map((lang) => ({ loc: absoluteSiteUrl(path, lang), ...rest }));
}

export interface PaperDayRow {
  date: string | null;
  updated_at: number | null;
}

export function paperSitemapUrls(
  days: readonly PaperDayRow[],
  pages: readonly { paper_id: string; day: string }[]
): SitemapUrl[] {
  const dayUrls = days.flatMap((row) =>
    row.date && DATE_RE.test(row.date)
      ? bothLangs(paperPath(row.date), {
          lastmod: sitemapLastmod(row.updated_at) ?? row.date,
          changefreq: "monthly",
          priority: "0.6",
        })
      : []
  );
  const pageUrls = pages.flatMap((row) =>
    PAPER_ID_RE.test(row.paper_id)
      ? bothLangs(rankedPaperPath(row.paper_id), {
          ...(DATE_RE.test(row.day) ? { lastmod: row.day } : {}),
          changefreq: "weekly",
          priority: "0.5",
        })
      : []
  );
  return [...dayUrls, ...pageUrls];
}

/** One stored benchmark of one model row. */
export interface ModelBenchmarkRow {
  release_id: string;
  benchmark: string;
}

/**
 * The model pages that `modelPageEntry` lets search engines index, each once,
 * at the address its page names canonical, and every benchmark's page.
 */
export function modelSitemapUrls(
  rows: readonly ModelReleaseRow[],
  benchmarks: readonly ModelBenchmarkRow[],
  storyRows: Parameters<typeof modelPageStories>[0]
): SitemapUrl[] {
  const stories = modelPageStories(storyRows);
  const byModel = new Map<string, ModelReleaseRow[]>();
  for (const row of rows) {
    const identity = modelIdentity(row.org, row.name);
    const held = byModel.get(identity);
    if (held) held.push(row);
    else byModel.set(identity, [row]);
  }
  const scored = new Set(benchmarks.map((row) => row.release_id));
  const models = [...byModel.values()].flatMap((variants) => {
    const page = modelPageEntry(variants, scored, stories);
    const day = archiveDateOfSec(
      Math.min(...variants.map((row) => row.released_at))
    );
    return page.indexable && day
      ? bothLangs(modelPath(page.key), {
          lastmod: day,
          changefreq: "weekly",
          priority: "0.5",
        })
      : [];
  });
  const listed = new Set(benchmarkDefinitions().map((def) => def.id));
  const boards = [...new Set(benchmarks.map((row) => row.benchmark))]
    .filter((id) => listed.has(id))
    .flatMap((id) =>
      bothLangs(`/models/benchmarks/${id}`, {
        changefreq: "weekly",
        priority: "0.5",
      })
    );
  return [...boards, ...models];
}

export async function loadPaperSitemapUrls(
  db: DbReader
): Promise<SitemapUrl[]> {
  const [days, pages] = await Promise.all([
    db
      .prepare("SELECT date, updated_at FROM paper_of_day ORDER BY date DESC")
      .all<PaperDayRow>(),
    loadPaperPageIds(db),
  ]);
  return paperSitemapUrls(days.results ?? [], pages);
}

export async function loadModelSitemapUrls(
  db: DbReader,
  now: number = Date.now()
): Promise<SitemapUrl[]> {
  const until = Math.floor(now / 1000) + 86_400;
  const [rows, benchmarks, stories] = await Promise.all([
    db
      .prepare(MODEL_RELEASES_SQL)
      .bind(0, until, MODEL_ROW_LIMIT)
      .all<ModelReleaseRow>(),
    db
      .prepare("SELECT DISTINCT release_id, benchmark FROM model_benchmarks")
      .all<ModelBenchmarkRow>(),
    db
      .prepare(
        `SELECT title, published_at FROM items
         WHERE status = 'published' ORDER BY published_at DESC`
      )
      .all<{ title: string; published_at: number }>(),
  ]);
  return modelSitemapUrls(
    rows.results ?? [],
    benchmarks.results ?? [],
    stories.results ?? []
  );
}
