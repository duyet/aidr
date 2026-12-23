/**
 * The ingest `paper-deck` step (DESIGN.md §6 and §8, unit 5). Of the top
 * papers by trend score that have a dossier, the first one with no deck gets
 * one: English, then Vietnamese from the accepted English deck, in the same
 * step, so both trace numbers against the same full text. A Vietnamese deck
 * is stored only when it passes the checks in `writeVietnameseDeck`;
 * otherwise the paper has English only and the page says so. A language
 * never falls back to the other.
 *
 * The full text is read again from arXiv HTML at deck time (never stored),
 * out of the subrequests the dossier step left this run. Rows are written
 * once: a stored deck is never replaced, and a failed language is retried
 * after 6 hours, 3 times at most.
 *
 * After the decks, one paper of the pool whose English deck has no finding
 * gets one (finding.ts), written into that deck's row as `$.findings` with
 * the number of tries in `$.findingTries`.
 */
import { normalizeArxivId } from "../../src/lib/paper.js";
import type { Deck } from "../../src/lib/paper-deck.js";
import type { FindingKind, Findings } from "../../src/lib/paper-finding.js";
import type { Env } from "../types.js";
import {
  DECK_ATTEMPTS,
  DECK_TIMEOUT_MS,
  type DeckInput,
  type DeckRun,
  writeEnglishDeck,
  writeVietnameseDeck,
} from "./deck.js";
import { readFulltext } from "./dossier.js";
import {
  FINDING_ATTEMPTS,
  FINDING_TIMEOUT_MS,
  writeFindings,
} from "./finding.js";
import { FirecrawlGate, SubrequestBudget } from "./read-source.js";
import { saveThumbnail } from "./thumbnail.js";
import { loadTrendCandidates, paperPool } from "./trend-load.js";

export type DeckLang = "en" | "vi";

/** The top papers by trend score the step looks at, as the dossier does. */
export const DECK_POOL = 8;
/** Papers that get a deck in one run, and in one UTC day. */
export const DECK_PAPERS_PER_RUN = 1;
export const DECK_PAPERS_PER_DAY = 8;
/** A language starts only while the run's tokens plus its estimate stay under this; it is a start gate, not a ceiling. */
export const DECK_RUN_TOKENS = 40_000;
/**
 * The estimate one language must fit before it starts: both attempts at the
 * median of fulltext-results.md (English 6,629 in and 2,071 out, Vietnamese
 * 5,622 in and 2,354 out). A language can spend more (17,929 measured).
 */
export const DECK_LANG_TOKENS: Record<DeckLang, number> = {
  en: 17_500,
  vi: 16_000,
};
/** The same estimate for a finding: two calls, each with one retry. */
export const FINDING_TOKENS = 18_000;
/** Runs that may try one paper's finding. */
export const FINDING_TRIES = 2;
/** Tries of one language before it stops, and the wait between them. */
export const DECK_TRIES = 3;
export const DECK_RETRY_SEC = 6 * 3600;
/** No language starts after this much step time. */
export const DECK_START_MS = 5 * 60_000;
/** The step's timeout: the last language, or the finding, may start at DECK_START_MS and run every attempt. */
export const DECK_STEP_TIMEOUT_MS =
  DECK_START_MS +
  Math.max(
    DECK_ATTEMPTS * DECK_TIMEOUT_MS,
    2 * FINDING_ATTEMPTS * FINDING_TIMEOUT_MS
  ) +
  60_000;
const REASON_MAX = 500;

export interface DeckRowState {
  hasDeck: boolean;
  attempts: number;
  updatedAt: number;
}

/** True when a language has no deck and may be tried now. */
export function deckDue(
  row: DeckRowState | undefined,
  nowSec: number
): boolean {
  if (!row) return true;
  return (
    !row.hasDeck &&
    row.attempts < DECK_TRIES &&
    row.updatedAt <= nowSec - DECK_RETRY_SEC
  );
}

export interface DeckJob {
  paperId: string;
  title: string;
  /** In order; Vietnamese runs only once English has a deck. */
  langs: DeckLang[];
}

const rowKey = (paperId: string, lang: DeckLang) => `${paperId}:${lang}`;

/** The papers to write, best score first, and the languages each needs. */
export function planDeckJobs(
  candidates: readonly {
    paperId: string;
    title: string;
    dossierAt: number | null;
  }[],
  rows: ReadonlyMap<string, DeckRowState>,
  nowSec: number,
  limit: number
): DeckJob[] {
  const jobs: DeckJob[] = [];
  for (const c of candidates) {
    if (jobs.length >= limit) break;
    if (c.dossierAt === null) continue;
    const en = rows.get(rowKey(c.paperId, "en"));
    const viDue = deckDue(rows.get(rowKey(c.paperId, "vi")), nowSec);
    const langs: DeckLang[] = en?.hasDeck
      ? viDue
        ? ["vi"]
        : []
      : deckDue(en, nowSec)
        ? viDue
          ? ["en", "vi"]
          : ["en"]
        : [];
    if (langs.length) jobs.push({ paperId: c.paperId, title: c.title, langs });
  }
  return jobs;
}

interface SourceRow {
  kind: string;
  via: string;
  facts: string;
}

function record(text: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v : null;
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];

/** What the dossier rows say, before the full text, and how that text was read. */
export function deckInputFromSources(
  title: string,
  sources: readonly SourceRow[]
): { input: DeckInput; fulltextVia: string | null } {
  const of = (kind: string) => sources.filter((s) => s.kind === kind);
  const hf = of("hf")[0] ? record(of("hf")[0].facts) : null;
  const pwc = of("pwc")[0] ? record(of("pwc")[0].facts) : null;
  const fulltexts = of("fulltext");
  const xs = of("x").map((s) => record(s.facts));
  const x = xs.find((f) => f.isAuthor === true) ?? xs[0] ?? null;
  const methods = Array.isArray(pwc?.methods)
    ? (pwc.methods as Record<string, unknown>[]).flatMap((m) =>
        str(m?.name) ? [m.name as string] : []
      )
    : [];
  return {
    input: {
      title,
      abstract: (str(hf?.abstract) ?? str(pwc?.abstract) ?? "")
        .replace(/\s+/g, " ")
        .trim(),
      hf: hf
        ? { aiSummary: str(hf.aiSummary), keywords: strs(hf.keywords) }
        : null,
      pwc: pwc ? { tldr: str(pwc.tldr), methods } : null,
      x:
        x && str(x.handle)
          ? {
              handle: x.handle as string,
              isAuthor: x.isAuthor === true,
              thread: strs(x.thread).length
                ? strs(x.thread)
                : [str(x.text) ?? ""],
            }
          : null,
      fulltext: null,
    },
    fulltextVia:
      fulltexts.find((s) => s.via === "fetch")?.via ??
      fulltexts[0]?.via ??
      null,
  };
}

export interface DeckLangResult {
  paperId: string;
  lang: DeckLang;
  ok: boolean;
  /** Model calls this run made for the language. */
  calls: number;
  model: string | null;
  tokens: number;
  ms: number;
  reason: string | null;
  /** Rows the write changed: 0 in a dry run or when the row moved on. */
  written: number;
  /** The accepted deck, for the dry-run report; never the prompt. */
  deck: Deck | null;
}

export interface FindingResult {
  paperId: string;
  /** The picture's kind, or null when none was written. */
  kind: FindingKind | null;
  calls: number;
  tokens: number;
  reason: string | null;
  /** The accepted words and numbers, for the dry-run report. */
  findings: Findings | null;
}

export interface DeckStepResult {
  pool: number;
  due: number;
  /** Papers given a deck or tried today, before this run. */
  today: number;
  langs: DeckLangResult[];
  finding: FindingResult | null;
  tokens: number;
  subrequests: number;
  allowance: { papers: number; tokens: number; subrequests: number };
  notes: string[];
  ms: number;
}

export interface DeckStepOptions {
  dryRun?: boolean;
  /** Subrequests the dossier step left this run; the full text takes one. */
  subrequestsLeft: number;
  papersPerRun?: number;
  runTokens?: number;
  /** Papers to write whatever the ranking says (the script's). */
  only?: readonly string[];
}

/**
 * Writes a language's row. A stored deck is never replaced, and a failed row
 * moves only once its retry wait is over, so a replayed write changes nothing.
 */
export const UPSERT_DECK_SQL = `INSERT INTO paper_decks (paper_id, lang, deck, attempts, reject_reason, model, created_at, updated_at)
VALUES (?, ?, ?, 1, ?, ?, ?, ?)
ON CONFLICT(paper_id, lang) DO UPDATE SET
  deck = excluded.deck,
  attempts = paper_decks.attempts + 1,
  reject_reason = excluded.reject_reason,
  model = excluded.model,
  updated_at = excluded.updated_at
WHERE paper_decks.deck IS NULL AND paper_decks.updated_at <= ?`;

async function writeRow(
  db: D1Database,
  paperId: string,
  lang: DeckLang,
  deck: Deck | null,
  reason: string | null,
  model: string | null,
  nowSec: number
): Promise<number> {
  const res = await db
    .prepare(UPSERT_DECK_SQL)
    .bind(
      paperId,
      lang,
      deck ? JSON.stringify(deck) : null,
      reason,
      model,
      nowSec,
      nowSec,
      nowSec - DECK_RETRY_SEC
    )
    .run();
  return res.meta?.changes ?? 0;
}

/** Why each attempt of a failed language was rejected, for the row and the step line. */
function runReason(run: DeckRun): string | null {
  if (run.deck) return null;
  const text = run.attempts
    .map(
      (a, i) =>
        `${i + 1}: ${a.error ?? (a.reasons.slice(0, 3).join("; ") || "rejected")}`
    )
    .join(" | ");
  return (text || "no attempt").slice(0, REASON_MAX);
}

async function loadRows(
  db: D1Database,
  paperIds: readonly string[]
): Promise<Map<string, DeckRowState>> {
  const out = new Map<string, DeckRowState>();
  if (!paperIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT paper_id, lang, deck IS NOT NULL AS has_deck, attempts, updated_at
       FROM paper_decks WHERE paper_id IN (SELECT value FROM json_each(?))`
    )
    .bind(JSON.stringify(paperIds))
    .all<{
      paper_id: string;
      lang: DeckLang;
      has_deck: number;
      attempts: number;
      updated_at: number;
    }>();
  for (const r of results ?? [])
    out.set(rowKey(r.paper_id, r.lang), {
      hasDeck: r.has_deck === 1,
      attempts: r.attempts,
      updatedAt: r.updated_at,
    });
  return out;
}

async function papersToday(db: D1Database, nowSec: number): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(DISTINCT paper_id) AS n FROM paper_decks WHERE updated_at >= ?"
    )
    .bind(nowSec - (nowSec % 86_400))
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function storedEnglish(
  db: D1Database,
  paperId: string
): Promise<Deck | null> {
  const row = await db
    .prepare(
      "SELECT deck FROM paper_decks WHERE paper_id = ? AND lang = 'en' AND deck IS NOT NULL"
    )
    .bind(paperId)
    .first<{ deck: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.deck) as Deck;
  } catch {
    return null;
  }
}

const runTokens = (run: DeckRun) =>
  run.attempts.reduce(
    (t, a) => t + (a.promptTokens ?? 0) + (a.completionTokens ?? 0),
    0
  );

/** The best-ranked pool paper with an English deck, no finding and a try left. */
async function findingDue(
  db: D1Database,
  paperIds: readonly string[]
): Promise<string | null> {
  const { results } = await db
    .prepare(
      `SELECT paper_id FROM paper_decks
       WHERE lang = 'en' AND deck IS NOT NULL
         AND json_extract(deck, '$.findings') IS NULL
         AND COALESCE(json_extract(deck, '$.findingTries'), 0) < ?
         AND paper_id IN (SELECT value FROM json_each(?))`
    )
    .bind(FINDING_TRIES, JSON.stringify(paperIds))
    .all<{ paper_id: string }>();
  const due = new Set((results ?? []).map((r) => r.paper_id));
  return paperIds.find((id) => due.has(id)) ?? null;
}

/** Writes one paper's finding. The paper this run decked keeps the text already read. */
async function runFinding(
  env: Env,
  o: {
    paperIds: readonly string[];
    titles: ReadonlyMap<string, string>;
    inputs: ReadonlyMap<string, DeckInput>;
    budget: SubrequestBudget;
    result: DeckStepResult;
    tokenBudget: number;
    late: boolean;
    dry: boolean;
  }
): Promise<void> {
  const db = env.DB;
  const { result } = o;
  // A dry run stores no deck, so the paper it decked is the one to draw.
  const paperId =
    (o.dry
      ? result.langs.find((l) => l.lang === "en" && l.ok)?.paperId
      : null) ?? (await findingDue(db, o.paperIds));
  if (!paperId) return;
  if (o.late || result.tokens + FINDING_TOKENS > o.tokenBudget) {
    result.notes.push(
      `${paperId} finding left for the next run: ${o.late ? "step time" : "token budget"} spent`
    );
    return;
  }
  let input = o.inputs.get(paperId);
  if (!input) {
    const { results } = await db
      .prepare("SELECT kind, via, facts FROM paper_sources WHERE paper_id = ?")
      .bind(paperId)
      .all<SourceRow>();
    input = deckInputFromSources(
      o.titles.get(paperId) ?? paperId,
      results ?? []
    ).input;
    const arxivId = normalizeArxivId(paperId);
    if (arxivId) {
      if (o.budget.left <= 0) {
        result.notes.push(
          `${paperId} finding left for the next run: request budget spent`
        );
        return;
      }
      const before = o.budget.used;
      const read = await readFulltext(arxivId, {
        budget: o.budget,
        firecrawl: new FirecrawlGate(undefined, 0, 0),
      });
      result.subrequests += o.budget.used - before;
      if (read.ok) input.fulltext = read.read.text;
    }
  }
  const run = await writeFindings(env, input);
  result.tokens += run.tokens;
  result.finding = {
    paperId,
    kind: run.findings?.en.kind ?? null,
    calls: run.calls,
    tokens: run.tokens,
    reason: run.reason,
    findings: run.findings,
  };
  if (o.dry) return;
  // json() of a null finding stores JSON null, which findingDue reads as none.
  await db
    .prepare(
      `UPDATE paper_decks SET deck = json_set(deck, '$.findings', json(?),
         '$.findingTries', CASE WHEN ? THEN ? ELSE COALESCE(json_extract(deck, '$.findingTries'), 0) + 1 END)
       WHERE paper_id = ? AND lang = 'en' AND deck IS NOT NULL`
    )
    .bind(
      JSON.stringify(run.findings),
      run.none ? 1 : 0,
      FINDING_TRIES,
      paperId
    )
    .run();
}

/** The `paper-deck` step. Never throws for one paper: its failure is a row and a note. */
export async function runPaperDecks(
  env: Env,
  nowMs: number,
  opts: DeckStepOptions,
  deps: { now?: () => number } = {}
): Promise<DeckStepResult> {
  const now = deps.now ?? Date.now;
  const t0 = now();
  const db = env.DB;
  const nowSec = Math.floor(nowMs / 1000);
  const dry = opts.dryRun === true;
  const tokenBudget = opts.runTokens ?? DECK_RUN_TOKENS;
  const budget = new SubrequestBudget(Math.max(0, opts.subrequestsLeft));
  const candidates = await loadTrendCandidates(db, nowMs);
  const pool = opts.only
    ? candidates.filter((c) => opts.only?.includes(c.paperId))
    : await paperPool(db, candidates, DECK_POOL);
  const [rows, today] = await Promise.all([
    loadRows(
      db,
      pool.map((c) => c.paperId)
    ),
    papersToday(db, nowSec),
  ]);
  const perRun = Math.max(
    0,
    Math.min(
      opts.papersPerRun ?? DECK_PAPERS_PER_RUN,
      opts.only ? Number.POSITIVE_INFINITY : DECK_PAPERS_PER_DAY - today
    )
  );
  const due = planDeckJobs(pool, rows, nowSec, pool.length);
  const result: DeckStepResult = {
    pool: pool.length,
    due: due.length,
    today,
    langs: [],
    finding: null,
    tokens: 0,
    subrequests: 0,
    allowance: {
      papers: perRun,
      tokens: tokenBudget,
      subrequests: budget.max,
    },
    notes: [],
    ms: 0,
  };
  if (due.length > perRun)
    result.notes.push(
      perRun === 0 && today >= DECK_PAPERS_PER_DAY
        ? `day cap: ${today} of ${DECK_PAPERS_PER_DAY} papers`
        : `${due.length - perRun} due papers left for later runs`
    );
  const fail = async (
    job: DeckJob,
    lang: DeckLang,
    reason: string
  ): Promise<void> => {
    result.langs.push({
      paperId: job.paperId,
      lang,
      ok: false,
      calls: 0,
      model: null,
      tokens: 0,
      ms: 0,
      reason,
      written: dry
        ? 0
        : await writeRow(db, job.paperId, lang, null, reason, null, nowSec),
      deck: null,
    });
  };
  const inputs = new Map<string, DeckInput>();
  for (const job of due.slice(0, perRun)) {
    try {
      const { results } = await db
        .prepare(
          "SELECT kind, via, facts FROM paper_sources WHERE paper_id = ?"
        )
        .bind(job.paperId)
        .all<SourceRow>();
      const { input, fulltextVia } = deckInputFromSources(
        job.title,
        results ?? []
      );
      if (!input.abstract) {
        await fail(job, job.langs[0], "no abstract in the dossier");
        continue;
      }
      const arxivId = normalizeArxivId(job.paperId);
      // The dossier asks Firecrawl for the PDF first, so `firecrawl` does not say whether arXiv has the HTML: try it, and without it write the deck from the summaries.
      if (fulltextVia && arxivId) {
        if (budget.left <= 0) {
          result.notes.push(
            `${job.paperId} left for the next run: request budget spent`
          );
          continue;
        }
        const before = budget.used;
        const read = await readFulltext(arxivId, {
          budget,
          firecrawl: new FirecrawlGate(undefined, 0, 0),
        });
        result.subrequests += budget.used - before;
        if (read.ok) {
          input.fulltext = read.read.text;
          // A Firecrawl dossier has no figure; this page may. No extra request.
          const figure = read.read.text.figure;
          if (figure && !dry)
            await saveThumbnail(
              db,
              job.paperId,
              { url: figure, source: "figure" },
              nowSec
            );
        } else {
          const miss = `full text: ${read.reason}${read.status ? ` ${read.status}` : ""}`;
          if (fulltextVia === "fetch") {
            await fail(job, job.langs[0], miss);
            continue;
          }
          result.notes.push(`${job.paperId} ${miss}, written from summaries`);
        }
      }
      inputs.set(job.paperId, input);
      let en =
        job.langs[0] === "vi" ? await storedEnglish(db, job.paperId) : null;
      for (const lang of job.langs) {
        if (lang === "vi" && !en) break;
        if (now() - t0 > DECK_START_MS) {
          result.notes.push(
            `${job.paperId} ${lang} left for the next run: step time spent`
          );
          break;
        }
        if (result.tokens + DECK_LANG_TOKENS[lang] > tokenBudget) {
          result.notes.push(
            `${job.paperId} ${lang} left for the next run: token budget spent`
          );
          break;
        }
        const started = now();
        const run =
          lang === "en"
            ? await writeEnglishDeck(env, input)
            : await writeVietnameseDeck(env, input, en as Deck);
        const tokens = runTokens(run);
        result.tokens += tokens;
        const reason = runReason(run);
        const model =
          run.attempts.find((a) => a.ok)?.model ??
          run.attempts[run.attempts.length - 1]?.model ??
          null;
        result.langs.push({
          paperId: job.paperId,
          lang,
          ok: run.deck !== null,
          calls: run.attempts.length,
          model,
          tokens,
          ms: now() - started,
          reason,
          written: dry
            ? 0
            : await writeRow(
                db,
                job.paperId,
                lang,
                run.deck,
                reason,
                model,
                nowSec
              ),
          deck: run.deck,
        });
        if (lang === "en") en = run.deck;
      }
    } catch (error) {
      result.notes.push(
        `${job.paperId} failed: ${error instanceof Error ? error.message : "error"}`
      );
    }
  }
  try {
    await runFinding(env, {
      paperIds: pool.map((c) => c.paperId),
      titles: new Map(pool.map((c) => [c.paperId, c.title])),
      inputs,
      budget,
      result,
      tokenBudget,
      late: now() - t0 > DECK_START_MS,
      dry,
    });
  } catch (error) {
    result.notes.push(
      `finding failed: ${error instanceof Error ? error.message : "error"}`
    );
  }
  result.ms = now() - t0;
  return result;
}
