import { stripTitleByline } from "../src/lib/plain-text.js";
import { llmTriesGateSql } from "./backfill.js";
import { fenceUntrusted } from "./llm/prompt-safety.js";
import {
  cardSummaryIssues,
  EN_SUMMARY_MAX_CHARS,
  EN_SUMMARY_TARGET_CHARS,
  shortenToCap,
} from "./summary-budget.js";
import { stripSourceBoilerplate } from "./translation-terms.js";

export const BACKFILL_EN_SUMMARY_CAP = 24;
export const EN_SUMMARY_BATCH_SIZE = 4;

/**
 * The English card summary: the stored one while current, the raw source text
 * until one exists. A current empty string is the "no text" mark (the source
 * had nothing to summarise), so it stays empty rather than showing the raw tagline.
 */
export function enSummarySql(alias = "i"): string {
  return `CASE WHEN ${alias}.summary_en IS NOT NULL
              AND ${alias}.summary_en_revision = ${alias}.source_revision
            THEN ${alias}.summary_en ELSE ${alias}.summary END`;
}

export function buildMissingEnSummaryQuery(
  limit = BACKFILL_EN_SUMMARY_CAP,
  nowSec?: number
): string {
  return `SELECT id, title, summary, source_revision FROM items
          WHERE status = 'published'
            AND source_lang = 'en'
            AND title IS NOT NULL AND TRIM(title) != ''
            AND (summary_en IS NULL OR summary_en_revision IS NOT source_revision)
            ${llmTriesGateSql("en-summary", "items.id", nowSec)}
          ORDER BY (summary LIKE '%[…]' OR summary LIKE '%[...]' OR summary LIKE '%[&#8230;]'
                    OR summary LIKE '%Read more' OR summary LIKE '%Continue reading') DESC,
                   published_at DESC
          LIMIT ${limit}`;
}

/**
 * One retry for a stored empty English summary whose page body is still empty.
 * A decline of real page text stays out: this only matches a blank body or the
 * boilerplate the no-text path used to store without asking the model. A row
 * that has already been sent (`item_llm_tries`) is not selected again.
 */
export function buildEmptyPageSummaryRetryQuery(
  limit = BACKFILL_EN_SUMMARY_CAP
): string {
  return `SELECT id, title, summary, source_revision FROM items
          WHERE status = 'published'
            AND source_lang = 'en'
            AND title IS NOT NULL AND TRIM(title) != ''
            AND summary_en = ''
            AND summary_en_revision = source_revision
            AND (
              summary IS NULL OR TRIM(summary) = ''
              OR summary LIKE 'By %/%'
              OR summary LIKE '%appeared first on%'
              OR summary LIKE '%Read more%'
              OR summary LIKE '%Continue reading%'
            )
            AND NOT EXISTS (
              SELECT 1 FROM item_llm_tries g
              WHERE g.item_id = items.id AND g.kind = 'en-summary' AND g.tries >= 1
            )
          ORDER BY published_at DESC
          LIMIT ${limit}`;
}

export const EN_SUMMARY_UPDATE_SQL = `UPDATE items
  SET summary_en = ?, summary_en_revision = ?
  WHERE id = ? AND source_revision = ?`;

export const EN_SUMMARY_NO_TEXT = "";

const SUMMARY_SOURCE_MAX_CHARS = 2000;

function clipSource(text: string): string {
  if (text.length <= SUMMARY_SOURCE_MAX_CHARS) return text;
  return text.slice(0, SUMMARY_SOURCE_MAX_CHARS).trim();
}

function cleanSource(text: string | null | undefined): string {
  return stripSourceBoilerplate(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the fetched page body has nothing left after boilerplate. */
export function pageHasNoText(summary: string | null | undefined): boolean {
  return cleanSource(summary) === "";
}

/** Quotes already stored on the story. Discussion rows are included; nothing is fetched. */
export function discussionQuotes(
  sources: readonly { quote?: string | null }[] | null | undefined
): string {
  if (!sources) return "";
  return sources
    .map((source) => (source.quote ?? "").replace(/\s+/g, " ").trim())
    .filter((quote) => quote.length > 0)
    .join("\n");
}

/**
 * What a same-language summary may use. A real page body wins. When that body
 * is empty, the title and any discussion already stored are the source. The
 * other language is never read.
 */
export function sameLanguageSummarySource(input: {
  title: string;
  summary?: string | null;
  discussion?: string | null;
}): string {
  const body = cleanSource(input.summary);
  if (body) return clipSource(body);
  const discussion = cleanSource(input.discussion);
  const title = stripTitleByline(input.title).replace(/\s+/g, " ").trim();
  return clipSource([discussion, title].filter(Boolean).join("\n"));
}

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
  /\b\d+\s+(?:comments?|upvotes?)\b/i,
  /\b\d+\s+points?\s+by\b/i,
  /\bno (?:usable|additional|further) (?:factual )?(?:content|facts|information)\b/i,
  /\b(?:was|were) provided\b/i,
];

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;

function numbers(text: string): Set<string> {
  return new Set((text.match(NUMBER_RE) ?? []).map((n) => n.replace(/,/g, "")));
}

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
  summary: string;
  fix?: string[];
}

export function enSummaryPrompt(batch: readonly EnSummaryInput[]): string {
  const fixRule = batch.some((item) => item.fix)
    ? '\n- An item with a "fix" list was answered before and broke those rules; write it again and fix every one.'
    : "";
  return `Write the English summary readers see for each AI/tech news item below.

Rules:
- Fluent, neutral English. One or two sentences, about ${EN_SUMMARY_TARGET_CHARS[0]} to ${EN_SUMMARY_TARGET_CHARS[1]} characters (25 to 30 words) in all and never over ${EN_SUMMARY_MAX_CHARS}: the most important fact first, then the one detail a reader needs next (a number, who, when, or why it matters). One sentence is enough when the text has one fact; never pad. Count the words before you answer: over 30 words, cut the least important detail. A list of specs or features is not a summary; pick the one that matters.
- Do not only repeat the title. When the text has a fact the title leaves out, lead with that.
- Use only facts in the item's title and text. Add nothing, guess nothing.
- Keep names, product names, numbers, dates, and hedges ("may", "reportedly") exactly as written.
- No hype or marketing words ("revolutionary", "game-changing", "exciting").
- Leave out site navigation, bylines, counters (points, comments, views), UI text, "[…]", "Read more", "Continue reading", links, and calls to subscribe.
- Every sentence ends with a full stop. Never end with an ellipsis.
- Do not start with "This article" or "The post"; state the news.
- If the title and text state no usable fact, return an empty summary for that item.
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

function resultRows(raw: unknown): unknown[] | undefined {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  for (const key of ["results", "summaries", "items"]) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return undefined;
}

interface EnSummaryRejection {
  i: number;
  issues: string[];
}

export interface EnSummaryBatchResult {
  results: EnSummaryResult[];
  rejected: EnSummaryRejection[];
}

export function isDeclined(issues: readonly string[]): boolean {
  return issues[0] === "empty";
}

export function isUnanswered(issues: readonly string[]): boolean {
  return issues[0] === "missing";
}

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
