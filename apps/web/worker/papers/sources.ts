/**
 * The paper catalog's sources (ALGORITHM.md §10e "Paper catalog"). Each one
 * is parsed into `PaperFacts`, the one shape `store.ts` upserts, so the
 * 30-minute step and the backfill run the same code.
 *
 * - Hugging Face Daily Papers, newest list or one date (`?date=`), and its
 *   trending list (`?sort=trending`). paperswithcode.com now redirects to
 *   huggingface.co/papers/trending, so trending is its successor.
 *   huggingface.co/robots.txt allows `/`.
 * - The arXiv announcement of cs.AI, cs.CL, cs.LG and cs.CV on
 *   rss.arxiv.org (no robots.txt). arxiv.org disallows `/api` and
 *   export.arxiv.org disallows everything, so the API is not used, and the
 *   feed is read at most once per announcement day.
 */
import { normalizeArxivId } from "../../src/lib/paper.js";
import { fetchWithSafeRedirects } from "../enrich.js";
import { HF_DAILY_PAPERS_URL, hfDailyPaper } from "../sources/hfpapers.js";
import {
  asArray,
  fetchSourceJson,
  SOURCE_USER_AGENT,
} from "../sources/http.js";
import { SourceFetchError, tagText } from "../sources/rss.js";

/** What one listing says about one paper. */
export interface PaperFacts {
  paperId: string;
  title: string;
  /** Up to `PAPER_AUTHORS_MAX` names, in listing order. */
  authors: string[];
  /** YYYY-MM-DD, UTC. */
  listedOn: string;
  hfListedOn: string | null;
  upvotes: number;
  /** Epoch seconds, the start of the hour it was seen trending. */
  trendingAt: number | null;
  /** Its place on that trending list, from 1; null off the list. */
  trendingRank: number | null;
  arxivListedOn: string | null;
}

export const PAPER_AUTHORS_MAX = 8;
/** The most one Daily Papers request returns; a full page asks for the next. */
export const HF_PAGE_SIZE = 100;
const HF_PAGES_MAX = 5;
export const ARXIV_LISTING_URL =
  "https://rss.arxiv.org/rss/cs.AI+cs.CL+cs.LG+cs.CV";

function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function cleanTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim();
}

/** Daily Papers entries as facts. Entries with no arXiv id are dropped. */
export function hfPaperFacts(
  body: unknown,
  trendingAt: number | null = null
): PaperFacts[] {
  const facts: PaperFacts[] = [];
  for (const [index, entry] of asArray(body).entries()) {
    const paper = hfDailyPaper(entry);
    const paperId = normalizeArxivId(paper?.id);
    if (!paper || !paperId) continue;
    const listedOn = utcDate(paper.listedAtMs);
    facts.push({
      paperId,
      title: cleanTitle(paper.title),
      authors: paper.authors.slice(0, PAPER_AUTHORS_MAX),
      listedOn,
      hfListedOn: listedOn,
      upvotes: Math.max(0, Math.trunc(paper.upvotes)),
      trendingAt,
      trendingRank: trendingAt === null ? null : index + 1,
      arxivListedOn: null,
    });
  }
  return facts;
}

/** Announced papers of an rss.arxiv.org feed: `new` and `cross` only, since
 *  `replace` is a new version of an older paper. */
export function arxivListingFacts(xml: string): PaperFacts[] {
  const facts: PaperFacts[] = [];
  for (const chunk of xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []) {
    const type = tagText(chunk, "arxiv:announce_type");
    if (type !== "new" && type !== "cross") continue;
    const link = tagText(chunk, "link") ?? "";
    const paperId = normalizeArxivId(link.split("/abs/")[1]);
    const title = tagText(chunk, "title");
    const published = Date.parse(tagText(chunk, "pubDate") ?? "");
    if (!paperId || !title || !Number.isFinite(published)) continue;
    const listedOn = utcDate(published);
    facts.push({
      paperId,
      title: cleanTitle(title),
      authors: (tagText(chunk, "dc:creator") ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)
        .slice(0, PAPER_AUTHORS_MAX),
      listedOn,
      hfListedOn: null,
      upvotes: 0,
      trendingAt: null,
      trendingRank: null,
      arxivListedOn: listedOn,
    });
  }
  return facts;
}

export function trendingHour(nowMs: number): number {
  return Math.floor(nowMs / 3_600_000) * 3600;
}

/** The newest Daily Papers (about two days at this size). */
export async function fetchHfLatest(): Promise<PaperFacts[]> {
  return hfPaperFacts(
    await fetchSourceJson(
      `${HF_DAILY_PAPERS_URL}?limit=${HF_PAGE_SIZE}`,
      "hf daily papers"
    )
  );
}

export async function fetchHfTrending(nowMs: number): Promise<PaperFacts[]> {
  return hfPaperFacts(
    await fetchSourceJson(
      `${HF_DAILY_PAPERS_URL}?sort=trending&limit=${HF_PAGE_SIZE}`,
      "hf trending papers"
    ),
    trendingHour(nowMs)
  );
}

/** Every Daily Paper of one date, page by page. */
export async function fetchHfDate(date: string): Promise<PaperFacts[]> {
  const facts: PaperFacts[] = [];
  for (let page = 0; page < HF_PAGES_MAX; page++) {
    const body = await fetchSourceJson(
      `${HF_DAILY_PAPERS_URL}?date=${date}&limit=${HF_PAGE_SIZE}&p=${page}`,
      `hf daily papers ${date}`
    );
    facts.push(...hfPaperFacts(body));
    if (asArray(body).length < HF_PAGE_SIZE) break;
  }
  return facts;
}

export async function fetchArxivListing(): Promise<PaperFacts[]> {
  let res: Response;
  try {
    res = await fetchWithSafeRedirects(ARXIV_LISTING_URL, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: "application/rss+xml, application/xml",
        "User-Agent": SOURCE_USER_AGENT,
      },
    });
  } catch (error) {
    throw new SourceFetchError(
      "fetch_failed",
      error instanceof Error ? error.message : "arxiv listing fetch failed"
    );
  }
  if (!res.ok) {
    throw new SourceFetchError(
      "fetch_failed",
      `arxiv listing returned ${res.status}`
    );
  }
  return arxivListingFacts(await res.text());
}
