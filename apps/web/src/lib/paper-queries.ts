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
import type { LeadFigures } from "./paper-board";
import type { Visual } from "./paper-deck";
import type { Findings } from "./paper-finding";
import { paperThumbPath } from "./paper-thumb";

export const PAPERS_LIST_DEFAULT = 14;
export const PAPERS_LIST_MAX = 60;

const SELECT = `SELECT p.date, p.item_id, p.paper_id, p.title, tr.title AS title_vi,
    p.authors, p.paper_url, p.abstract, p.signals, p.explainer_en, p.explainer_vi,
    pp.thumbnail_url AS thumb_source
  FROM paper_of_day p
  LEFT JOIN translations tr ON tr.item_id = p.item_id AND tr.lang = 'vi'
  LEFT JOIN papers pp ON pp.paper_id = p.paper_id`;

interface PaperRow {
  date: string;
  item_id: string;
  paper_id: string | null;
  title: string;
  title_vi: string | null;
  authors: string;
  paper_url: string;
  abstract: string;
  signals: string;
  explainer_en: string | null;
  explainer_vi: string | null;
  thumb_source: string | null;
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
    thumbnail_url: paperThumbPath(row.paper_id, row.thumb_source),
    abstract: row.abstract,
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
    lead_figure: { en: null, vi: null },
    findings: null,
  };
}

export const PAPER_RELATED_MAX = 5;
export const PAPER_MODELS_MAX = 6;

// json_each keeps the id list one bound parameter (D1 allows 100).
const RELATED_NEWS_SQL = `SELECT ps.paper_id, s.id, s.title, tr.title AS title_vi, s.published_at,
    s.image_url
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

const ID_LIST = "(SELECT value FROM json_each(?))";

/** The results chart of a stored deck, else its slide 1 diagram, read in SQL. */
const LEAD_FIGURES_SQL = `SELECT d.paper_id, d.lang,
    COALESCE(
      (SELECT json_extract(s.value, '$.visual') FROM json_each(d.deck, '$.slides') s
        WHERE json_extract(s.value, '$.visual.kind') = 'bars'
        ORDER BY CAST(s.key AS INTEGER) LIMIT 1),
      json_extract(d.deck, '$.slides[0].visual')
    ) AS figure, json_extract(d.deck, '$.findings') AS findings
  FROM paper_decks d
  WHERE d.deck IS NOT NULL AND d.paper_id IN ${ID_LIST}`;

interface PaperPictures {
  lead: LeadFigures;
  findings: Findings | null;
}

/** The lead figure (DESIGN.md §9, the card's figure) and the finding of each paper, per language. */
async function loadPictures(
  db: DbReader,
  paperIds: readonly string[]
): Promise<Map<string, PaperPictures>> {
  const out = new Map<string, PaperPictures>();
  const { results } = await db
    .prepare(LEAD_FIGURES_SQL)
    .bind(JSON.stringify([...new Set(paperIds)]))
    .all<{
      paper_id: string;
      lang: string;
      figure: string | null;
      findings: string | null;
    }>();
  for (const row of results ?? []) {
    if (row.lang !== "en" && row.lang !== "vi") continue;
    const figure =
      row.figure === null ? null : parseJson<Visual | null>(row.figure, null);
    const entry = out.get(row.paper_id) ?? {
      lead: { en: null, vi: null },
      findings: null,
    };
    entry.lead[row.lang] = figure;
    if (row.findings) entry.findings = parseJson(row.findings, null);
    out.set(row.paper_id, entry);
  }
  return out;
}

interface Relations {
  related_news: PaperStory[];
  models: PaperModel[];
  lead_figure: LeadFigures;
  findings: Findings | null;
}

export async function loadPaperRelations(
  db: DbReader,
  paperIds: readonly string[]
): Promise<Map<string, Relations>> {
  const out = new Map<string, Relations>();
  if (paperIds.length === 0) return out;
  const ids = JSON.stringify([...new Set(paperIds)]);
  const [news, models, figures] = await Promise.all([
    db
      .prepare(RELATED_NEWS_SQL)
      .bind(ids)
      .all<PaperStory & { paper_id: string }>(),
    db
      .prepare(PAPER_MODELS_SQL)
      .bind(ids)
      .all<PaperModel & { paper_id: string }>(),
    loadPictures(db, paperIds),
  ]);
  const of = (id: string): Relations => {
    let rel = out.get(id);
    if (!rel) {
      rel = {
        related_news: [],
        models: [],
        lead_figure: figures.get(id)?.lead ?? { en: null, vi: null },
        findings: figures.get(id)?.findings ?? null,
      };
      out.set(id, rel);
    }
    return rel;
  };
  for (const { paper_id, ...story } of news.results ?? []) {
    const rel = of(paper_id);
    if (!rel.related_news.some((s) => s.id === story.id))
      rel.related_news.push({ ...story, image_url: story.image_url || null });
  }
  for (const { paper_id, ...model } of models.results ?? []) {
    of(paper_id).models.push(model);
  }
  for (const id of figures.keys()) of(id);
  return out;
}

async function withRelations<
  T extends { paper_id: string | null; item_id?: string } & Relations,
>(db: DbReader, papers: T[]): Promise<T[]> {
  const relations = await loadPaperRelations(
    db,
    papers.flatMap((p) => (p.paper_id ? [p.paper_id] : []))
  );
  for (const paper of papers) {
    const rel = paper.paper_id ? relations.get(paper.paper_id) : undefined;
    if (!rel) continue;
    paper.related_news = rel.related_news
      .filter((story) => story.id !== paper.item_id)
      .slice(0, PAPER_RELATED_MAX);
    paper.models = rel.models.slice(0, PAPER_MODELS_MAX);
    paper.lead_figure = rel.lead_figure;
    paper.findings = rel.findings;
  }
  return papers;
}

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
/** The newest trending list is shown only while it is this fresh. */
const TRENDING_FRESH_SEC = 36 * 3600;

const CATALOG_COLUMNS = `paper_id, title, authors, hf_listed_on, listed_on,
  upvotes, trending_at, arxiv_listed_on, thumbnail_url`;

/** A paper picked as paper of the day is under the earlier picks already. */
const NOT_PICKED = `paper_id NOT IN (
  SELECT paper_id FROM paper_of_day WHERE paper_id IS NOT NULL)`;

/** The newest trending list, in Hugging Face's order. */
const TRENDING_SQL = `SELECT ${CATALOG_COLUMNS} FROM papers
  WHERE trending_at = (SELECT MAX(trending_at) FROM papers)
    AND trending_at >= ? AND ${NOT_PICKED}
  ORDER BY trending_rank, paper_id LIMIT ?`;

/**
 * The most upvoted Daily Papers of each day, then the arXiv papers no Daily
 * Papers list carried that a published AI;DR story links, dated by their
 * announcement.
 */
const RECENT_SQL = `SELECT ${CATALOG_COLUMNS}, day FROM (
    SELECT ${CATALOG_COLUMNS}, hf_listed_on AS day, ROW_NUMBER() OVER (
      PARTITION BY hf_listed_on ORDER BY upvotes DESC, paper_id
    ) AS rank_in_day
    FROM papers WHERE hf_listed_on >= ? AND ${NOT_PICKED}
  ) WHERE rank_in_day <= ?
  UNION ALL
  SELECT ${CATALOG_COLUMNS}, arxiv_listed_on AS day FROM papers p
  WHERE p.hf_listed_on IS NULL AND p.arxiv_listed_on >= ? AND ${NOT_PICKED}
    AND EXISTS (
      SELECT 1 FROM paper_stories ps
      JOIN items i ON i.id = ps.item_id
      JOIN items s ON s.id = COALESCE(i.duplicate_of, i.id)
      WHERE ps.paper_id = p.paper_id AND s.status = 'published')
  ORDER BY day DESC, upvotes DESC, paper_id`;

interface CatalogRow {
  paper_id: string;
  title: string;
  authors: string;
  hf_listed_on: string | null;
  listed_on: string;
  upvotes: number;
  trending_at: number | null;
  arxiv_listed_on: string | null;
  thumbnail_url: string | null;
}

function toListing(row: CatalogRow, trendingAt: number | null): PaperListing {
  const authors = parseJson<unknown>(row.authors, []);
  const sources: PaperListingSource[] = [];
  if (row.hf_listed_on) sources.push("hf-daily");
  if (trendingAt !== null && row.trending_at === trendingAt)
    sources.push("hf-trending");
  if (row.arxiv_listed_on) sources.push("arxiv");
  return {
    paper_id: row.paper_id,
    title: row.title,
    authors: Array.isArray(authors)
      ? authors.filter((a): a is string => typeof a === "string")
      : [],
    listed_on: row.hf_listed_on ?? row.arxiv_listed_on ?? row.listed_on,
    upvotes: row.upvotes,
    sources,
    paper_url: arxivAbsUrl(row.paper_id),
    thumbnail_url: paperThumbPath(row.paper_id, row.thumbnail_url),
    related_news: [],
    models: [],
    lead_figure: { en: null, vi: null },
    findings: null,
  };
}

/**
 * The catalog (`papers`): Hugging Face's newest trending list in its own
 * order, and the recent Daily Papers by day. A paper already picked as paper
 * of the day is left out.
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
      .prepare(TRENDING_SQL)
      .bind(nowSec - TRENDING_FRESH_SEC, PAPER_TRENDING_MAX)
      .all<CatalogRow>(),
    db
      .prepare(RECENT_SQL)
      .bind(since, PAPER_CATALOG_PER_DAY, since)
      .all<CatalogRow>(),
  ]);
  const trendingRows = trending.results ?? [];
  const latest = trendingRows[0]?.trending_at ?? null;
  const listings = [...trendingRows, ...(recent.results ?? [])].map((row) =>
    toListing(row, latest)
  );
  await withRelations(db, listings);
  return {
    trending: listings.slice(0, trendingRows.length),
    recent: listings.slice(trendingRows.length),
  };
}
