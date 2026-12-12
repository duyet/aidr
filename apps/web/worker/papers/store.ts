/**
 * The paper catalog's writes (ALGORITHM.md §10e "Paper catalog"): the
 * `papers` upsert, the story and model links, the ingest `papers` step and
 * the admin backfill. Every write is an upsert or INSERT OR IGNORE, so a
 * replayed step or a rerun backfill leaves the same rows.
 */
import { paperIdsInText } from "../../src/lib/paper.js";
import { paperIdsFromTags } from "../model-releases/facts.js";
import { LINK_MODEL_SQL } from "../model-releases/store.js";
import {
  asArray,
  asRecord,
  asString,
  fetchSourceJson,
} from "../sources/http.js";
import {
  fetchArxivListing,
  fetchHfDate,
  fetchHfLatest,
  fetchHfTrending,
  type PaperFacts,
} from "./sources.js";

/**
 * The first title wins. Dates keep the earliest, upvotes and the trending
 * hour the highest (with the rank of that hour's list), so an old backfill page never lowers a live value. The
 * WHERE skips the write when nothing would change.
 */
export const UPSERT_PAPER_SQL = `INSERT INTO papers (
  paper_id, title, authors, listed_on, hf_listed_on, upvotes, trending_at,
  trending_rank, arxiv_listed_on, first_seen_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(paper_id) DO UPDATE SET
  authors = CASE WHEN papers.authors = '[]' THEN excluded.authors ELSE papers.authors END,
  listed_on = MIN(papers.listed_on, excluded.listed_on),
  hf_listed_on = COALESCE(MIN(papers.hf_listed_on, excluded.hf_listed_on), papers.hf_listed_on, excluded.hf_listed_on),
  upvotes = MAX(papers.upvotes, excluded.upvotes),
  trending_rank = CASE WHEN excluded.trending_at >= COALESCE(papers.trending_at, 0) THEN excluded.trending_rank ELSE papers.trending_rank END,
  trending_at = COALESCE(MAX(papers.trending_at, excluded.trending_at), papers.trending_at, excluded.trending_at),
  arxiv_listed_on = COALESCE(MIN(papers.arxiv_listed_on, excluded.arxiv_listed_on), papers.arxiv_listed_on, excluded.arxiv_listed_on),
  updated_at = excluded.updated_at
WHERE excluded.upvotes > papers.upvotes
  OR excluded.listed_on < papers.listed_on
  OR (excluded.hf_listed_on IS NOT NULL AND (papers.hf_listed_on IS NULL OR excluded.hf_listed_on < papers.hf_listed_on))
  OR (excluded.trending_at IS NOT NULL AND (papers.trending_at IS NULL OR excluded.trending_at > papers.trending_at))
  OR (excluded.trending_at = papers.trending_at AND excluded.trending_rank IS NOT papers.trending_rank)
  OR (excluded.arxiv_listed_on IS NOT NULL AND (papers.arxiv_listed_on IS NULL OR excluded.arxiv_listed_on < papers.arxiv_listed_on))
  OR (papers.authors = '[]' AND excluded.authors <> '[]')`;

const LINK_STORY_SQL =
  "INSERT OR IGNORE INTO paper_stories (paper_id, item_id) VALUES (?, ?)";

/** Statements per D1 batch. */
const BATCH = 200;

async function runBatches(
  db: D1Database,
  stmts: D1PreparedStatement[]
): Promise<number> {
  let changed = 0;
  for (let i = 0; i < stmts.length; i += BATCH) {
    const results = await db.batch(stmts.slice(i, i + BATCH));
    for (const result of results) changed += result.meta?.changes ?? 0;
  }
  return changed;
}

/** Upserts the facts; returns how many rows were inserted or changed. */
export async function upsertPapers(
  db: D1Database,
  facts: readonly PaperFacts[],
  nowSec: number
): Promise<number> {
  const stmt = db.prepare(UPSERT_PAPER_SQL);
  return runBatches(
    db,
    facts.map((f) =>
      stmt.bind(
        f.paperId,
        f.title,
        JSON.stringify(f.authors),
        f.listedOn,
        f.hfListedOn,
        f.upvotes,
        f.trendingAt,
        f.trendingRank,
        f.arxivListedOn,
        nowSec,
        nowSec
      )
    )
  );
}

const LINK_ITEMS_SQL = `SELECT id, url, summary FROM items
WHERE fetched_at >= ? AND fetched_at < ?
  AND (url LIKE '%arxiv.org/%' OR url LIKE '%huggingface.co/papers/%' OR summary LIKE '%arxiv%')`;

const LINK_SOURCES_SQL = `SELECT s.item_id, s.url FROM items i
JOIN item_sources s ON s.item_id = i.id
WHERE i.fetched_at >= ? AND i.fetched_at < ?
  AND (s.url LIKE '%arxiv.org/%' OR s.url LIKE '%huggingface.co/papers/%')`;

/** (paper, item) pairs named by an item's link, summary or key sources. */
export function storyLinks(
  items: readonly { id: string; url: string; summary: string | null }[],
  sources: readonly { item_id: string; url: string | null }[]
): [string, string][] {
  const pairs = new Map<string, [string, string]>();
  const add = (itemId: string, text: string | null) => {
    for (const paperId of paperIdsInText(text))
      pairs.set(`${paperId} ${itemId}`, [paperId, itemId]);
  };
  for (const item of items) {
    add(item.id, item.url);
    add(item.id, item.summary);
  }
  for (const source of sources) add(source.item_id, source.url);
  return [...pairs.values()];
}

/** Links every item fetched in [fromSec, toSec) to the papers it names. */
export async function linkPaperStories(
  db: D1Database,
  fromSec: number,
  toSec: number
): Promise<number> {
  const [items, sources] = await Promise.all([
    db
      .prepare(LINK_ITEMS_SQL)
      .bind(fromSec, toSec)
      .all<{ id: string; url: string; summary: string | null }>(),
    db
      .prepare(LINK_SOURCES_SQL)
      .bind(fromSec, toSec)
      .all<{ item_id: string; url: string | null }>(),
  ]);
  const stmt = db.prepare(LINK_STORY_SQL);
  return runBatches(
    db,
    storyLinks(items.results ?? [], sources.results ?? []).map(([p, i]) =>
      stmt.bind(p, i)
    )
  );
}

/** Items fetched this long ago are relinked every run; the overlap makes a
 *  failed run harmless. */
const LINK_LOOKBACK_SEC = 6 * 3600;

export interface PapersStepResult {
  papers: number;
  links: number;
  notes: string[];
}

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** arXiv announces Sunday to Thursday evenings (ET); its feed is dated the
 *  next day and empty on Saturday and Sunday. Read it once a dated day. */
async function arxivLastListed(
  db: D1Database,
  nowMs: number
): Promise<string | null> {
  const weekday = new Date(nowMs).getUTCDay();
  if (weekday === 0 || weekday === 6) return null;
  const row = await db
    .prepare("SELECT MAX(arxiv_listed_on) AS last FROM papers")
    .first<{ last: string | null }>();
  const last = row?.last ?? "";
  return last < utcDay(nowMs) ? last : null;
}

/**
 * The ingest `papers` step: the newest Daily Papers, the trending list and,
 * once per arXiv announcement, the arXiv listing, then the story links of
 * recently fetched items. A source that fails is noted and skipped.
 */
export async function collectPapers(
  db: D1Database,
  nowMs: number
): Promise<PapersStepResult> {
  const notes: string[] = [];
  const facts: PaperFacts[] = [];
  const read = async (label: string, load: () => Promise<PaperFacts[]>) => {
    try {
      const got = await load();
      facts.push(...got);
      notes.push(`${label} ${got.length}`);
    } catch (error) {
      notes.push(
        `${label} failed: ${error instanceof Error ? error.message : "error"}`
      );
    }
  };
  await read("hf", fetchHfLatest);
  await read("trending", () => fetchHfTrending(nowMs));
  const arxivLast = await arxivLastListed(db, nowMs);
  // The feed still holds the last announcement until the next one: a
  // listing already stored is not written again.
  if (arxivLast !== null)
    await read("arxiv", async () =>
      (await fetchArxivListing()).filter(
        (f) => (f.arxivListedOn ?? "") > arxivLast
      )
    );
  const nowSec = Math.floor(nowMs / 1000);
  const papers = await upsertPapers(db, facts, nowSec);
  const links = await linkPaperStories(
    db,
    nowSec - LINK_LOOKBACK_SEC,
    nowSec + 60
  );
  return { papers, links, notes };
}

export const BACKFILL_MAX_DAYS = 31;

export interface PaperBackfillResult {
  dates: string[];
  fetched: number;
  papers: number;
  links: number;
  failed: string[];
}

/**
 * Daily Papers of each date in the list, then the story links of items
 * fetched from the first date to the day after the last. Rerunning it
 * changes nothing that the first run wrote.
 */
export async function backfillPaperDates(
  db: D1Database,
  dates: readonly string[],
  nowMs: number
): Promise<PaperBackfillResult> {
  const facts: PaperFacts[] = [];
  const failed: string[] = [];
  for (const date of dates) {
    try {
      facts.push(...(await fetchHfDate(date)));
    } catch {
      failed.push(date);
    }
  }
  const nowSec = Math.floor(nowMs / 1000);
  const papers = await upsertPapers(db, facts, nowSec);
  const sorted = [...dates].sort();
  const fromSec = Date.parse(`${sorted[0]}T00:00:00Z`) / 1000;
  const toSec =
    Date.parse(`${sorted[sorted.length - 1]}T00:00:00Z`) / 1000 + 2 * 86_400;
  const links = await linkPaperStories(
    db,
    fromSec,
    Math.min(toSec, nowSec + 60)
  );
  return { dates: sorted, fetched: facts.length, papers, links, failed };
}

export interface PaperModelBackfillResult {
  scanned: number;
  links: number;
  failed: number;
  /** Pass as `after` for the next page; null when every model was read. */
  next: string | null;
}

/**
 * Model links for Hugging Face model releases stored before their tags
 * were read: one `/api/models/<repo>` request per release, in key order
 * from `after`.
 */
export async function backfillPaperModels(
  db: D1Database,
  after: string,
  limit: number
): Promise<PaperModelBackfillResult> {
  const { results } = await db
    .prepare(
      `SELECT key, weights_url FROM model_releases
       WHERE key > ? AND key LIKE 'hf:%' AND weights_url IS NOT NULL
       ORDER BY key LIMIT ?`
    )
    .bind(after, limit)
    .all<{ key: string; weights_url: string }>();
  const rows = results ?? [];
  const stmt = db.prepare(LINK_MODEL_SQL);
  const stmts: D1PreparedStatement[] = [];
  let failed = 0;
  for (const row of rows) {
    const repo = new URL(row.weights_url).pathname.slice(1);
    try {
      const body = asRecord(
        await fetchSourceJson(
          `https://huggingface.co/api/models/${repo}`,
          `hf model ${repo}`
        )
      );
      const tags = asArray(body.tags).map(asString).filter(Boolean);
      for (const paperId of paperIdsFromTags(tags))
        stmts.push(stmt.bind(paperId, row.key));
    } catch {
      failed++;
    }
  }
  const links = await runBatches(db, stmts);
  return {
    scanned: rows.length,
    links,
    failed,
    next: rows.length === limit ? rows[rows.length - 1].key : null,
  };
}
