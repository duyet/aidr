import type { DbReader } from "./db";
import {
  arxivAbsUrl,
  isPaperDate,
  type PaperCatalog,
  type PaperListing,
  type PaperListingSource,
  type PaperModel,
  type PaperOfDay,
  type PaperSignals,
  type PaperStory,
  readStoredExplainer,
} from "./paper";

/** Recent picks a list shows by default, and the most a request may ask. */
export const PAPERS_LIST_DEFAULT = 14;
export const PAPERS_LIST_MAX = 60;

const SELECT = `SELECT p.date, p.item_id, p.paper_id, p.title, tr.title AS title_vi,
    p.authors, p.paper_url, p.signals, p.explainer_en, p.explainer_vi
  FROM paper_of_day p
  LEFT JOIN translations tr ON tr.item_id = p.item_id AND tr.lang = 'vi'`;

interface PaperRow {
  date: string;
  item_id: string;
  paper_id: string | null;
  title: string;
  title_vi: string | null;
  authors: string;
  paper_url: string;
  signals: string;
  explainer_en: string | null;
  explainer_vi: string | null;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toPaper(row: PaperRow): PaperOfDay {
  const authors = parseJson<unknown>(row.authors, []);
  const signals = parseJson<Partial<PaperSignals>>(row.signals, {});
  return {
    date: row.date,
    item_id: row.item_id,
    paper_id: row.paper_id,
    title: row.title,
    title_vi: row.title_vi,
    authors: Array.isArray(authors)
      ? authors.filter((a): a is string => typeof a === "string")
      : [],
    paper_url: row.paper_url,
    signals: {
      upvotes: signals.upvotes ?? 0,
      mentions: signals.mentions ?? 0,
      importance: signals.importance ?? 0,
      points: signals.points ?? 0,
      score: signals.score ?? 0,
    },
    explainer_en: readStoredExplainer(row.explainer_en, "en"),
    explainer_vi: readStoredExplainer(row.explainer_vi, "vi"),
    related_news: [],
    models: [],
  };
}

/** Per paper, at most this many stories and models. */
export const PAPER_RELATED_MAX = 5;
export const PAPER_MODELS_MAX = 6;

// json_each keeps the id list one bound parameter (D1 allows 100).
const RELATED_NEWS_SQL = `SELECT ps.paper_id, s.id, s.title, tr.title AS title_vi, s.published_at
  FROM paper_stories ps
  JOIN items i ON i.id = ps.item_id
  JOIN items s ON s.id = COALESCE(i.duplicate_of, i.id)
  LEFT JOIN translations tr ON tr.item_id = s.id AND tr.lang = 'vi'
  WHERE ps.paper_id IN (SELECT value FROM json_each(?)) AND s.status = 'published'
  ORDER BY s.published_at DESC`;

const PAPER_MODELS_SQL = `SELECT pm.paper_id, m.key, m.name, m.org,
    COALESCE(m.weights_url, m.api_url) AS url
  FROM paper_models pm
  JOIN model_releases m ON m.key = pm.model_key
  WHERE pm.paper_id IN (SELECT value FROM json_each(?))
  ORDER BY m.released_at DESC`;

interface Relations {
  related_news: PaperStory[];
  models: PaperModel[];
}

/** Published stories and model releases linked to each paper id. */
export async function loadPaperRelations(
  db: DbReader,
  paperIds: readonly string[]
): Promise<Map<string, Relations>> {
  const out = new Map<string, Relations>();
  if (paperIds.length === 0) return out;
  const ids = JSON.stringify([...new Set(paperIds)]);
  const [news, models] = await Promise.all([
    db
      .prepare(RELATED_NEWS_SQL)
      .bind(ids)
      .all<PaperStory & { paper_id: string }>(),
    db
      .prepare(PAPER_MODELS_SQL)
      .bind(ids)
      .all<PaperModel & { paper_id: string }>(),
  ]);
  const of = (id: string): Relations => {
    let rel = out.get(id);
    if (!rel) {
      rel = { related_news: [], models: [] };
      out.set(id, rel);
    }
    return rel;
  };
  for (const { paper_id, ...story } of news.results ?? []) {
    const rel = of(paper_id);
    if (
      rel.related_news.length < PAPER_RELATED_MAX &&
      !rel.related_news.some((s) => s.id === story.id)
    )
      rel.related_news.push(story);
  }
  for (const { paper_id, ...model } of models.results ?? []) {
    const rel = of(paper_id);
    if (rel.models.length < PAPER_MODELS_MAX) rel.models.push(model);
  }
  return out;
}

async function withRelations<T extends { paper_id: string | null } & Relations>(
  db: DbReader,
  papers: T[]
): Promise<T[]> {
  const relations = await loadPaperRelations(
    db,
    papers.flatMap((p) => (p.paper_id ? [p.paper_id] : []))
  );
  for (const paper of papers) {
    const rel = paper.paper_id ? relations.get(paper.paper_id) : undefined;
    if (rel) Object.assign(paper, rel);
  }
  return papers;
}

/** One date's pick, or null when the date is malformed or has none. */
export async function loadPaper(
  db: DbReader,
  date: string
): Promise<PaperOfDay | null> {
  if (!isPaperDate(date)) return null;
  const row = await db
    .prepare(`${SELECT} WHERE p.date = ?`)
    .bind(date)
    .first<PaperRow>();
  if (!row) return null;
  const [paper] = await withRelations(db, [toPaper(row)]);
  return paper;
}

/** The newest picks, newest first. */
export async function listPapers(
  db: DbReader,
  limit: number = PAPERS_LIST_DEFAULT
): Promise<PaperOfDay[]> {
  const n = Math.min(
    Math.max(Math.trunc(limit) || PAPERS_LIST_DEFAULT, 1),
    PAPERS_LIST_MAX
  );
  const { results } = await db
    .prepare(`${SELECT} ORDER BY p.date DESC LIMIT ?`)
    .bind(n)
    .all<PaperRow>();
  return withRelations(db, (results ?? []).map(toPaper));
}

/** Catalog days the API shows, and papers per day. */
export const PAPER_CATALOG_DAYS = 7;
export const PAPER_CATALOG_PER_DAY = 8;
export const PAPER_TRENDING_MAX = 10;
/** A paper counts as trending for a day after it was last seen there. */
const TRENDING_FRESH_SEC = 36 * 3600;

const CATALOG_COLUMNS = `paper_id, title, authors, hf_listed_on, listed_on,
  upvotes, trending_at, arxiv_listed_on`;

interface CatalogRow {
  paper_id: string;
  title: string;
  authors: string;
  hf_listed_on: string | null;
  listed_on: string;
  upvotes: number;
  trending_at: number | null;
  arxiv_listed_on: string | null;
}

function toListing(row: CatalogRow, nowSec: number): PaperListing {
  const authors = parseJson<unknown>(row.authors, []);
  const sources: PaperListingSource[] = [];
  if (row.hf_listed_on) sources.push("hf-daily");
  if (
    row.trending_at !== null &&
    row.trending_at >= nowSec - TRENDING_FRESH_SEC
  )
    sources.push("hf-trending");
  if (row.arxiv_listed_on) sources.push("arxiv");
  return {
    paper_id: row.paper_id,
    title: row.title,
    authors: Array.isArray(authors)
      ? authors.filter((a): a is string => typeof a === "string")
      : [],
    listed_on: row.hf_listed_on ?? row.listed_on,
    upvotes: row.upvotes,
    sources,
    paper_url: arxivAbsUrl(row.paper_id),
    related_news: [],
    models: [],
  };
}

/**
 * The catalog (`papers`): what is trending on Hugging Face now, and the
 * most upvoted Daily Papers of each of the last days. arXiv-only papers are
 * link targets, not listed: the listing has a thousand a day.
 */
export async function loadPaperCatalog(
  db: DbReader,
  nowMs: number = Date.now()
): Promise<PaperCatalog> {
  const nowSec = Math.floor(nowMs / 1000);
  const since = new Date(nowMs - PAPER_CATALOG_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const [trending, recent] = await Promise.all([
    db
      .prepare(
        `SELECT ${CATALOG_COLUMNS} FROM papers
         WHERE trending_at >= ? ORDER BY upvotes DESC, paper_id LIMIT ?`
      )
      .bind(nowSec - TRENDING_FRESH_SEC, PAPER_TRENDING_MAX)
      .all<CatalogRow>(),
    db
      .prepare(
        `SELECT ${CATALOG_COLUMNS} FROM (
           SELECT *, ROW_NUMBER() OVER (
             PARTITION BY hf_listed_on ORDER BY upvotes DESC, paper_id
           ) AS rank_in_day
           FROM papers WHERE hf_listed_on >= ?
         ) WHERE rank_in_day <= ?
         ORDER BY hf_listed_on DESC, upvotes DESC, paper_id`
      )
      .bind(since, PAPER_CATALOG_PER_DAY)
      .all<CatalogRow>(),
  ]);
  const listings = [
    ...(trending.results ?? []).map((r) => toListing(r, nowSec)),
    ...(recent.results ?? []).map((r) => toListing(r, nowSec)),
  ];
  await withRelations(db, listings);
  return {
    trending: listings.slice(0, trending.results?.length ?? 0),
    recent: listings.slice(trending.results?.length ?? 0),
  };
}
