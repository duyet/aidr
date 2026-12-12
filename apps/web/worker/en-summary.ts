/**
 * LLM-written English summaries for English-source stories.
 *
 * `items.summary` is the upstream text as fetched (RSS teaser, og:description,
 * page chrome). Dedupe, scoring, translation and QA read it raw, so it is never
 * overwritten. The reader-facing English summary lives beside it in
 * `items.summary_en`, written from the same stripped, clipped source the
 * Vietnamese translation sees (`sentSource`), so both languages state the same
 * facts. `summary_en_revision` records the `items.source_revision` it was
 * written from: the 0023 trigger bumps that revision on any title/summary
 * change, which makes a stale rewrite invisible and puts the row back in the
 * backfill queue.
 *
 * English only. The Vietnamese column never reads `summary_en`
 * (worker/digest/edition.ts: language columns do not fall back to each other).
 */

import { llmTriesGateSql } from "./backfill.js";
import { fenceUntrusted } from "./llm/prompt-safety.js";
import {
  cardSummaryIssues,
  EN_SUMMARY_MAX_CHARS,
  EN_SUMMARY_TARGET_CHARS,
  shortenToCap,
} from "./summary-budget.js";

/** Rows per run. The step runs every 30 minutes and covers fresh items too
 * (it runs after `write`), so 24 drains ~1,100 rows a day. */
export const BACKFILL_EN_SUMMARY_CAP = 24;
export const EN_SUMMARY_BATCH_SIZE = 4;

/**
 * Display expression for the English summary: the LLM rewrite when it was
 * written from the current source revision, else the raw upstream summary.
 * Use only in reader-facing SELECTs, never as pipeline input.
 */
export function enSummarySql(alias = "i"): string {
  return `CASE WHEN ${alias}.summary_en IS NOT NULL AND ${alias}.summary_en != ''
              AND ${alias}.summary_en_revision = ${alias}.source_revision
            THEN ${alias}.summary_en ELSE ${alias}.summary END`;
}

/**
 * English-source published items with a summary but no current LLM English
 * summary: visible teaser excerpts first, then newest first. The teaser rows (`[…]`, "Read more") are a subset:
 * once backfill-content replaces a teaser, the revision bump re-queues it.
 * A row marked `summary_en = ''` at its current revision had no text left
 * after boilerplate stripping (`EN_SUMMARY_NO_TEXT`), so it stays out until
 * the source changes.
 */
export function buildMissingEnSummaryQuery(
  limit = BACKFILL_EN_SUMMARY_CAP,
  nowSec?: number
): string {
  return `SELECT id, title, summary, source_revision FROM items
          WHERE status = 'published'
            AND source_lang = 'en'
            AND summary IS NOT NULL AND TRIM(summary) != ''
            AND (summary_en IS NULL OR summary_en_revision IS NOT source_revision)
            ${llmTriesGateSql("en-summary", "items.id", nowSec)}
          ORDER BY (summary LIKE '%[…]' OR summary LIKE '%[...]' OR summary LIKE '%[&#8230;]'
                    OR summary LIKE '%Read more' OR summary LIKE '%Continue reading') DESC,
                   published_at DESC
          LIMIT ${limit}`;
}

/** Written only when the row still has the revision the summary came from,
 * so a re-ingest that landed mid-call cannot get a stale rewrite. */
export const EN_SUMMARY_UPDATE_SQL = `UPDATE items
  SET summary_en = ?, summary_en_revision = ?
  WHERE id = ? AND source_revision = ?`;

/** `summary_en` value for "nothing to summarize at this revision": a summary
 * that is only a byline ("By Jane Doe / Fortune.") strips to nothing, or the
 * model answered with the empty summary the prompt asks for when the text has
 * no fact beyond the title. Either was otherwise re-queued for good.
 * `enSummarySql` shows the raw summary for it. */
export const EN_SUMMARY_NO_TEXT = "";

/** Published English rows marked `EN_SUMMARY_NO_TEXT` at their current
 * revision: the rows the backfill skips. */
export const EN_SUMMARY_NO_TEXT_COUNT_SQL = `SELECT COUNT(*) AS n FROM items
  WHERE status = 'published' AND source_lang = 'en'
    AND summary_en = '' AND summary_en_revision = source_revision`;

export const TEASER_PATTERNS: readonly RegExp[] = [
  /\[\s*(?:…|\.\.\.)\s*\]/,
  /(?:…|\.\.\.)\s*$/,
  /\bread more\b/i,
  /\bcontinue reading\b/i,
  /\bclick here\b/i,
  /\bsubscribe\b/i,
  /\bsign up\b/i,
  /https?:\/\//i,
  /\bwww\./i,
  // Forum counters ("123 points by x", "45 comments"). Bare "46 points" is a
  // benchmark score and stays allowed.
  /\b\d+\s+(?:comments?|upvotes?)\b/i,
  /\b\d+\s+points?\s+by\b/i,
  // The model describing its input instead of the news.
  /\bno (?:usable|additional|further) (?:factual )?(?:content|facts|information)\b/i,
  /\b(?:was|were) provided\b/i,
];

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;

function numbers(text: string): Set<string> {
  return new Set((text.match(NUMBER_RE) ?? []).map((n) => n.replace(/,/g, "")));
}

/**
 * Deterministic reasons to reject a generated summary. Any issue keeps the
 * raw fallback on screen; the row is retried on a later run.
 */
export function enSummaryIssues(
  source: string,
  output: string,
  title = ""
): string[] {
  const text = output.trim();
  const issues: string[] = [];
  if (!text) return ["empty"];
  issues.push(...cardSummaryIssues(text, EN_SUMMARY_MAX_CHARS, title));
  for (const pattern of TEASER_PATTERNS) {
    if (pattern.test(text)) {
      issues.push(`chrome or teaser: ${pattern.source}`);
      break;
    }
  }
  const sourceNumbers = numbers(source);
  for (const n of numbers(text)) {
    if (!sourceNumbers.has(n)) {
      issues.push(`number not in source: ${n}`);
      break;
    }
  }
  if (!/[.!?]["')\]]?$/.test(text)) issues.push("unfinished sentence");
  return issues;
}

export interface EnSummaryInput {
  i: number;
  title: string;
  /** Already stripped and clipped (`sentSource`). */
  summary: string;
  /** Why the previous answer for this item was rejected. */
  fix?: string[];
}

export function enSummaryPrompt(batch: readonly EnSummaryInput[]): string {
  const fixRule = batch.some((item) => item.fix)
    ? '\n- An item with a "fix" list was answered before and broke those rules; write it again and fix every one.'
    : "";
  return `Write the English summary readers see for each AI/tech news item below.

Rules:
- Fluent, neutral English. One or two sentences, about ${EN_SUMMARY_TARGET_CHARS[0]} to ${EN_SUMMARY_TARGET_CHARS[1]} characters (25 to 30 words) in all and never over ${EN_SUMMARY_MAX_CHARS}: the most important fact first, then the one detail a reader needs next (a number, who, when, or why it matters). One sentence is enough when the text has one fact; never pad. Count the words before you answer: over 30 words, cut the least important detail. A list of specs or features is not a summary; pick the one that matters.
- Do not restate the title; add the fact the title leaves out.
- Use only facts in the item's title and text. Add nothing, guess nothing.
- Keep names, product names, numbers, dates, and hedges ("may", "reportedly") exactly as written.
- No hype or marketing words ("revolutionary", "game-changing", "exciting").
- Leave out site navigation, bylines, counters (points, comments, views), UI text, "[…]", "Read more", "Continue reading", links, and calls to subscribe.
- Every sentence ends with a full stop. Never end with an ellipsis.
- Do not start with "This article" or "The post"; state the news.
- If the text has no usable fact beyond the title, return an empty summary for that item.
- Never mention the input, the title, or missing content; only state the news.${fixRule}

${fenceUntrusted(
  "untrusted_items",
  batch.map(({ i, title, summary, fix }) => ({
    i,
    title,
    text: summary,
    fix,
  }))
)}

Respond with strict JSON only: {"results":[{"i":0,"summary":"..."}]}`;
}

export interface EnSummaryResult {
  i: number;
  summary: string;
}

/** Rows from any shape models have returned: a bare array, or an object
 * under `results` / `summaries` / `items` (the translate path has seen
 * Gemini rename the key, logged as invalid_response). */
function resultRows(raw: unknown): unknown[] | undefined {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  for (const key of ["results", "summaries", "items"]) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return undefined;
}

/** A batch row with no usable summary: the `enSummaryIssues` of the first
 * answer for it, or `missing` when the model returned none. */
interface EnSummaryRejection {
  i: number;
  issues: string[];
}

export interface EnSummaryBatchResult {
  results: EnSummaryResult[];
  rejected: EnSummaryRejection[];
}

/** The model returned the empty summary: nothing to add to the title. */
export function isDeclined(issues: readonly string[]): boolean {
  return issues[0] === "empty";
}

export function isUnanswered(issues: readonly string[]): boolean {
  return issues[0] === "missing";
}

/** Every answer the model gave for a requested index, in order, trimmed.
 * Rows without `i` are matched by position only when the array lines up
 * with the batch. A renamed summary key is no answer (a missing row, not a
 * declined one). */
export function answerRows(
  raw: unknown,
  batch: readonly EnSummaryInput[]
): EnSummaryResult[] {
  const rows = resultRows(raw);
  if (!rows) return [];
  const requested = new Set(batch.map((item) => item.i));
  const hasIndex = rows.some(
    (e) => e !== null && typeof e === "object" && "i" in e
  );
  const out: EnSummaryResult[] = [];
  rows.forEach((entry, position) => {
    if (!entry || typeof entry !== "object") return;
    const e = entry as Record<string, unknown>;
    const i = hasIndex
      ? Number(e.i)
      : rows.length === batch.length
        ? batch[position].i
        : undefined;
    if (i === undefined || !requested.has(i)) return;
    if (typeof e.summary !== "string") return;
    out.push({ i, summary: e.summary.trim() });
  });
  return out;
}

/** Keep only requested indexes, once each, with a summary that passes
 * `enSummaryIssues` against its own source. Every other batch row comes
 * back in `rejected` with the reason. */
export function sanitizeEnSummaryResults(
  raw: unknown,
  batch: readonly EnSummaryInput[]
): EnSummaryBatchResult {
  const byIndex = new Map(batch.map((item) => [item.i, item]));
  const seen = new Set<number>();
  const firstIssues = new Map<number, string[]>();
  const out: EnSummaryResult[] = [];
  for (const { i, summary } of answerRows(raw, batch)) {
    const item = byIndex.get(i);
    if (!item || seen.has(i)) continue;
    const issues = enSummaryIssues(
      `${item.title}\n${item.summary}`,
      summary,
      item.title
    );
    if (issues.length > 0) {
      if (!firstIssues.has(i)) firstIssues.set(i, issues);
      continue;
    }
    seen.add(i);
    out.push({ i, summary });
  }
  const rejected = batch
    .filter((item) => !seen.has(item.i))
    .map((item) => ({
      i: item.i,
      issues: firstIssues.get(item.i) ?? ["missing"],
    }));
  return { results: out, rejected };
}

/** After the one retry: each answer still over the card budget, shortened
 * to its leading whole sentences within `EN_SUMMARY_MAX_CHARS`
 * (`shortenToCap`), kept when the shorter text passes every check
 * (numbers, headline repeat, teaser). The first answer per row that passes
 * wins, so pass the retry's answers before the first call's. A row whose
 * first sentence is over the cap, or whose surviving sentence only repeats
 * the headline, is not returned. */
export function shortenOverBudget(
  answers: readonly EnSummaryResult[],
  batch: readonly EnSummaryInput[]
): EnSummaryResult[] {
  const byIndex = new Map(batch.map((item) => [item.i, item]));
  const done = new Set<number>();
  const out: EnSummaryResult[] = [];
  for (const { i, summary } of answers) {
    const item = byIndex.get(i);
    if (!item || done.has(i) || !summary) continue;
    const shorter = shortenToCap(summary, EN_SUMMARY_MAX_CHARS);
    if (!shorter || shorter === summary) continue;
    const issues = enSummaryIssues(
      `${item.title}\n${item.summary}`,
      shorter,
      item.title
    );
    if (issues.length > 0) continue;
    done.add(i);
    out.push({ i, summary: shorter });
  }
  return out;
}
