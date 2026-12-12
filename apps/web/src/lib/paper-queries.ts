import type { DbReader } from "./db";
import {
  isPaperDate,
  type PaperOfDay,
  type PaperSignals,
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
  };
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
  return row ? toPaper(row) : null;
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
  return (results ?? []).map(toPaper);
}
