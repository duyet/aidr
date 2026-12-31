/**
 * D1 reads of the /papers board (src/lib/paper-board.ts). Every read is
 * bounded: at most BOARD_CARDS papers plus the pick, the last 14 trend days,
 * and the facts the figures draw, projected in SQL so no full source text
 * leaves the database.
 */
import type { DbReader } from "./db";
import { arxivAbsUrl, type PaperOfDay } from "./paper";
import {
  arxivYear,
  type LineageMethod,
  type PaperBoard,
  type PaperCard,
  type PaperFacts,
  type QuadrantPoint,
  type TrendPoint,
} from "./paper-board";
import type { Deck } from "./paper-deck";
import { type Finding, readFinding } from "./paper-finding";
import { listPapers, loadPaper, PAPERS_LIST_DEFAULT } from "./paper-queries";
import type { SourceKind } from "./paper-source";
import { paperThumbPath } from "./paper-thumb";
import type { Lang } from "./types";

export const BOARD_CARDS = 12;
export const BOARD_TREND_DAYS = 14;
const WINDOW_DAYS = 14;
const QUADRANT_MAX = 300;
const DAY_MS = 86_400_000;

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

/** A stored deck, kept only when it has the version 1 shape. */
function readDeck(raw: string | null): Deck | null {
  const deck = parseJson<Partial<Deck> | null>(raw, null);
  return deck &&
    deck.version === 1 &&
    Array.isArray(deck.slides) &&
    deck.slides.length > 0 &&
    Array.isArray(deck.glossary)
    ? (deck as Deck)
    : null;
}

const ID_LIST = "(SELECT value FROM json_each(?))";

interface PaperRow {
  paper_id: string;
  title: string;
  authors: string;
  listed_on: string;
  hf_listed_on: string | null;
  upvotes: number;
  dossier_at: number | null;
  thumbnail_url: string | null;
}

const PAPER_COLUMNS =
  "paper_id, title, authors, listed_on, hf_listed_on, upvotes, dossier_at, thumbnail_url";

/** One row per source kind, with only the fields the figures draw. */
const FACTS_SQL = `SELECT paper_id, kind, status,
    CASE kind
      WHEN 'hf' THEN json_object(
        'org', json_extract(facts, '$.org'),
        'githubRepo', json_extract(facts, '$.githubRepo'),
        'githubStars', json_extract(facts, '$.githubStars'),
        'modelRepos', json(COALESCE(json_extract(facts, '$.modelRepos'), '[]')))
      WHEN 'pwc' THEN json_object(
        'methods', json((SELECT json_group_array(json_object(
            'name', json_extract(m.value, '$.name'),
            'originPaper', json_extract(m.value, '$.originPaper')))
          FROM json_each(facts, '$.methods') m)),
        'methodCount', json_array_length(facts, '$.methods'),
        'taskCount', json_array_length(facts, '$.tasks'),
        'modelRepos', json(COALESCE(json_extract(facts, '$.modelRepos'), '[]')))
      WHEN 'x' THEN json_object(
        'handle', json_extract(facts, '$.handle'),
        'isAuthor', json_extract(facts, '$.isAuthor'))
      ELSE '{}'
    END AS facts
  FROM paper_sources WHERE paper_id IN ${ID_LIST}`;

interface FactsRow {
  paper_id: string;
  kind: string;
  status: number;
  facts: string;
}

const KINDS: ReadonlySet<string> = new Set([
  "hf",
  "pwc",
  "fulltext",
  "repo",
  "x",
  "model-card",
]);

function buildFacts(rows: readonly FactsRow[], swept: boolean): PaperFacts {
  const facts: PaperFacts = {
    found: [],
    swept,
    org: null,
    githubRepo: null,
    githubStars: 0,
    modelRepos: [],
    methodCount: 0,
    taskCount: 0,
    lineage: [],
    xHandle: null,
  };
  const models = new Set<string>();
  for (const row of rows) {
    if (!KINDS.has(row.kind) || row.status < 200 || row.status >= 300) continue;
    const kind = row.kind as SourceKind;
    if (!facts.found.includes(kind)) facts.found.push(kind);
    const f = parseJson<Record<string, unknown>>(row.facts, {});
    if (kind === "hf") {
      facts.org = typeof f.org === "string" ? f.org : facts.org;
      facts.githubRepo =
        typeof f.githubRepo === "string" ? f.githubRepo : facts.githubRepo;
      facts.githubStars = Number(f.githubStars) || 0;
      for (const m of strings(f.modelRepos)) models.add(m);
    } else if (kind === "pwc") {
      facts.methodCount = Number(f.methodCount) || 0;
      facts.taskCount = Number(f.taskCount) || 0;
      for (const m of strings(f.modelRepos)) models.add(m);
      const methods = Array.isArray(f.methods) ? f.methods : [];
      const lineage: LineageMethod[] = [];
      for (const m of methods as Record<string, unknown>[]) {
        const year = arxivYear(
          typeof m.originPaper === "string" ? m.originPaper : null
        );
        if (year !== null && typeof m.name === "string")
          lineage.push({ name: m.name, year });
      }
      facts.lineage = lineage;
    } else if (kind === "x" && f.isAuthor) {
      facts.xHandle = typeof f.handle === "string" ? f.handle : null;
    }
  }
  facts.modelRepos = [...models];
  return facts;
}

const TREND_SQL = `SELECT paper_id, day, score, rank FROM paper_trend_days
  WHERE day >= ? AND paper_id IN ${ID_LIST} ORDER BY day`;

const DECKS_SQL = `SELECT paper_id, lang, CASE WHEN lang = ?1
      THEN json_remove(deck, '$.findings', '$.findingTries') END AS deck,
    json_extract(deck, '$.findings.' || ?1) AS finding
  FROM paper_decks WHERE deck IS NOT NULL AND paper_id IN (SELECT value FROM json_each(?2))`;

const COUNTS_SQL = `SELECT ids.value AS paper_id,
    (SELECT COUNT(DISTINCT COALESCE(i.duplicate_of, i.id)) FROM paper_stories ps
      JOIN items i ON i.id = ps.item_id
      JOIN items s ON s.id = COALESCE(i.duplicate_of, i.id)
      WHERE ps.paper_id = ids.value AND s.status = 'published') AS stories,
    (SELECT COUNT(*) FROM paper_models pm WHERE pm.paper_id = ids.value) AS models
  FROM json_each(?) ids`;

/** Cards for the given papers, in the given order, in one language. */
export async function loadPaperCards(
  db: DbReader,
  rows: readonly PaperRow[],
  ranks: ReadonlyMap<string, number>,
  lang: Lang,
  latestDay: string | null
): Promise<PaperCard[]> {
  if (rows.length === 0) return [];
  const ids = JSON.stringify(rows.map((r) => r.paper_id));
  const since = latestDay
    ? utcDay(
        Date.parse(`${latestDay}T00:00:00Z`) - (BOARD_TREND_DAYS - 1) * DAY_MS
      )
    : null;
  const [decks, facts, trend, counts] = await Promise.all([
    db.prepare(DECKS_SQL).bind(lang, ids).all<{
      paper_id: string;
      lang: string;
      deck: string | null;
      finding: string | null;
    }>(),
    db.prepare(FACTS_SQL).bind(ids).all<FactsRow>(),
    since
      ? db
          .prepare(TREND_SQL)
          .bind(since, ids)
          .all<TrendPoint & { paper_id: string }>()
      : Promise.resolve({
          results: [] as (TrendPoint & { paper_id: string })[],
        }),
    db
      .prepare(COUNTS_SQL)
      .bind(ids)
      .all<{ paper_id: string; stories: number; models: number }>(),
  ]);
  const deckOf = new Map<string, Deck | null>();
  const findingOf = new Map<string, Finding>();
  const elsewhere = new Set<string>();
  for (const d of decks.results ?? []) {
    if (d.lang === lang) deckOf.set(d.paper_id, readDeck(d.deck));
    else elsewhere.add(d.paper_id);
    const finding = readFinding(d.finding);
    if (finding) findingOf.set(d.paper_id, finding);
  }
  const factRows = new Map<string, FactsRow[]>();
  for (const f of facts.results ?? [])
    factRows.set(f.paper_id, [...(factRows.get(f.paper_id) ?? []), f]);
  const points = new Map<string, TrendPoint[]>();
  for (const { paper_id, day, score, rank } of trend.results ?? [])
    points.set(paper_id, [
      ...(points.get(paper_id) ?? []),
      { day, score, rank },
    ]);
  const countOf = new Map((counts.results ?? []).map((c) => [c.paper_id, c]));
  return rows.map((row) => {
    const deck = deckOf.get(row.paper_id) ?? null;
    const sourceRows = factRows.get(row.paper_id) ?? [];
    return {
      paper_id: row.paper_id,
      title: row.title,
      authors: strings(parseJson<unknown>(row.authors, [])),
      listed_on: row.hf_listed_on ?? row.listed_on,
      upvotes: row.upvotes,
      paper_url: arxivAbsUrl(row.paper_id),
      rank: ranks.get(row.paper_id) ?? null,
      trend: points.get(row.paper_id) ?? [],
      deck,
      finding: findingOf.get(row.paper_id) ?? null,
      deck_elsewhere: deck === null && elsewhere.has(row.paper_id),
      thumbnail_url: paperThumbPath(row.paper_id, row.thumbnail_url),
      facts:
        sourceRows.length > 0 || row.dossier_at !== null
          ? buildFacts(sourceRows, row.dossier_at !== null)
          : null,
      stories: countOf.get(row.paper_id)?.stories ?? 0,
      models: countOf.get(row.paper_id)?.models ?? 0,
    };
  });
}

const QUADRANT_SQL = `SELECT p.paper_id, p.title, p.upvotes,
    CAST(json_extract(s.facts, '$.githubStars') AS INTEGER) AS stars
  FROM papers p JOIN paper_sources s ON s.paper_id = p.paper_id AND s.kind = 'hf'
  WHERE p.listed_on >= ? AND p.upvotes > 0
    AND CAST(json_extract(s.facts, '$.githubStars') AS INTEGER) > 0
  ORDER BY p.upvotes DESC LIMIT ${QUADRANT_MAX}`;

async function paperRows(
  db: DbReader,
  ids: readonly string[]
): Promise<Map<string, PaperRow>> {
  if (ids.length === 0) return new Map();
  const { results } = await db
    .prepare(`SELECT ${PAPER_COLUMNS} FROM papers WHERE paper_id IN ${ID_LIST}`)
    .bind(JSON.stringify(ids))
    .all<PaperRow>();
  return new Map((results ?? []).map((r) => [r.paper_id, r]));
}

/** The ranked papers: the newest stored trend day, else the window by upvotes. */
async function rankedRows(
  db: DbReader,
  nowMs: number,
  exclude: string | null
): Promise<{
  rows: PaperRow[];
  ranks: Map<string, number>;
  latestDay: string | null;
}> {
  const latest = await db
    .prepare("SELECT MAX(day) AS day FROM paper_trend_days")
    .first<{ day: string | null }>();
  const latestDay = latest?.day ?? null;
  if (latestDay) {
    const { results } = await db
      .prepare(
        `SELECT t.rank, ${PAPER_COLUMNS.split(", ")
          .map((c) => `p.${c}`)
          .join(", ")}
         FROM paper_trend_days t JOIN papers p ON p.paper_id = t.paper_id
         WHERE t.day = ? AND t.paper_id <> ? ORDER BY t.rank LIMIT ?`
      )
      .bind(latestDay, exclude ?? "", BOARD_CARDS)
      .all<PaperRow & { rank: number }>();
    const rows = results ?? [];
    return {
      rows,
      ranks: new Map(rows.map((r) => [r.paper_id, r.rank])),
      latestDay,
    };
  }
  const { results } = await db
    .prepare(
      `SELECT ${PAPER_COLUMNS} FROM papers WHERE listed_on >= ? AND paper_id <> ?
       ORDER BY upvotes DESC, paper_id LIMIT ?`
    )
    .bind(utcDay(nowMs - 7 * DAY_MS), exclude ?? "", BOARD_CARDS)
    .all<PaperRow>();
  return { rows: results ?? [], ranks: new Map(), latestDay: null };
}

/** The card of one pick's paper, or null when the pick names no catalog paper. */
export async function loadPickCard(
  db: DbReader,
  pick: PaperOfDay,
  lang: Lang
): Promise<PaperCard | null> {
  if (!pick.paper_id) return null;
  const [row, latest] = await Promise.all([
    paperRows(db, [pick.paper_id]),
    db
      .prepare("SELECT MAX(day) AS day FROM paper_trend_days")
      .first<{ day: string | null }>(),
  ]);
  const paper = row.get(pick.paper_id);
  if (!paper) return null;
  const rank = latest?.day
    ? await db
        .prepare(
          "SELECT rank FROM paper_trend_days WHERE day = ? AND paper_id = ?"
        )
        .bind(latest.day, pick.paper_id)
        .first<{ rank: number }>()
    : null;
  const ranks = new Map(rank ? [[pick.paper_id, rank.rank]] : []);
  const [card] = await loadPaperCards(
    db,
    [paper],
    ranks,
    lang,
    latest?.day ?? null
  );
  return card ?? null;
}

/** Everything /papers draws, in one language. */
export async function loadPaperBoard(
  db: DbReader,
  lang: Lang,
  nowMs: number = Date.now()
): Promise<PaperBoard> {
  const [pick, ...earlier] = await listPapers(db, PAPERS_LIST_DEFAULT);
  const [ranked, quadrant, pickCard] = await Promise.all([
    rankedRows(db, nowMs, pick?.paper_id ?? null),
    db
      .prepare(QUADRANT_SQL)
      .bind(utcDay(nowMs - WINDOW_DAYS * DAY_MS))
      .all<QuadrantPoint>(),
    pick ? loadPickCard(db, pick, lang) : Promise.resolve(null),
  ]);
  const cards = await loadPaperCards(
    db,
    ranked.rows,
    ranked.ranks,
    lang,
    ranked.latestDay
  );
  return {
    pick: pick ?? null,
    earlier,
    pickCard,
    cards,
    quadrant: quadrant.results ?? [],
  };
}

/**
 * One ranked card from the /papers board, or null when that id is not in the
 * ranked list. The paper of the day is excluded, same as the board's cards.
 */
export async function loadRankedPaper(
  db: DbReader,
  paperId: string,
  lang: Lang,
  nowMs: number = Date.now()
): Promise<PaperCard | null> {
  const [pick] = await listPapers(db, 1);
  const ranked = await rankedRows(db, nowMs, pick?.paper_id ?? null);
  const row =
    ranked.rows.find((r) => r.paper_id === paperId) ??
    (await formerBoardRow(db, paperId));
  if (!row) return null;
  const [card] = await loadPaperCards(
    db,
    [row],
    ranked.ranks,
    lang,
    ranked.latestDay
  );
  return card ?? null;
}

/**
 * A paper that an earlier board linked to keeps its page once it drops off
 * the board, so a URL that was shared or indexed never turns into a 404. The
 * board holds BOARD_CARDS papers after the pick, so ranks up to one past it
 * were shown. A paper of the day reads on its day page instead.
 */
const FORMER_BOARD_SQL = `SELECT ${PAPER_COLUMNS} FROM papers
  WHERE paper_id = ?1
    AND EXISTS (SELECT 1 FROM paper_trend_days t WHERE t.paper_id = ?1 AND t.rank <= ?2)
    AND NOT EXISTS (SELECT 1 FROM paper_of_day d WHERE d.paper_id = ?1)`;

async function formerBoardRow(
  db: DbReader,
  paperId: string
): Promise<PaperRow | null> {
  return db
    .prepare(FORMER_BOARD_SQL)
    .bind(paperId, BOARD_CARDS + 1)
    .first<PaperRow>();
}

/** The ids of every paper that has its own page: FORMER_BOARD_SQL's rule. */
const PAPER_PAGE_IDS_SQL = `SELECT t.paper_id AS paper_id, MAX(t.day) AS day
  FROM paper_trend_days t JOIN papers p ON p.paper_id = t.paper_id
  WHERE t.rank <= ?1
    AND NOT EXISTS (SELECT 1 FROM paper_of_day d WHERE d.paper_id = t.paper_id)
  GROUP BY t.paper_id ORDER BY day DESC, t.paper_id`;

export async function loadPaperPageIds(
  db: DbReader
): Promise<{ paper_id: string; day: string }[]> {
  const { results } = await db
    .prepare(PAPER_PAGE_IDS_SQL)
    .bind(BOARD_CARDS + 1)
    .all<{ paper_id: string; day: string }>();
  return results ?? [];
}

/** One day's pick with its card, for /papers/{date}. */
export async function loadPaperDay(
  db: DbReader,
  date: string,
  lang: Lang
): Promise<{ paper: PaperOfDay; card: PaperCard | null } | null> {
  const paper = await loadPaper(db, date);
  if (!paper) return null;
  return { paper, card: await loadPickCard(db, paper, lang) };
}
