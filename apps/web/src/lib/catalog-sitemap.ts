import { benchmarkDefinitions } from "../../worker/model-benchmarks/registry.js";
import type { DbReader } from "./db";
import { absoluteSiteUrl } from "./locale-url";
import { modelPath } from "./model-path";
import {
  groupModelReleases,
  MODEL_RELEASES_SQL,
  type ModelReleaseRow,
} from "./model-releases";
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

/**
 * One URL per model as the Models listing groups them, so a key folded into
 * another model's entry is left out, as its page names that entry canonical.
 */
export function modelSitemapUrls(
  rows: readonly ModelReleaseRow[],
  benchmarkIds: readonly string[]
): SitemapUrl[] {
  const models = groupModelReleases(rows, "en").flatMap((release) =>
    release.models.flatMap((model) =>
      bothLangs(modelPath(model.key), {
        ...(release.date ? { lastmod: release.date } : {}),
        changefreq: "weekly",
        priority: "0.5",
      })
    )
  );
  const listed = new Set(benchmarkDefinitions().map((def) => def.id));
  const boards = benchmarkIds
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
  const [rows, boards] = await Promise.all([
    db
      .prepare(MODEL_RELEASES_SQL)
      .bind(0, Math.floor(now / 1000) + 86_400, MODEL_ROW_LIMIT)
      .all<ModelReleaseRow>(),
    db
      .prepare("SELECT DISTINCT benchmark FROM model_benchmarks")
      .all<{ benchmark: string }>(),
  ]);
  return modelSitemapUrls(
    rows.results ?? [],
    (boards.results ?? []).map((row) => row.benchmark)
  );
}
