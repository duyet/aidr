import { stripTitleByline } from "../../src/lib/plain-text.js";
import { chunk } from "../chunk.js";
import { mapWithConcurrency } from "../concurrency.js";
import {
  answerRows,
  type EnSummaryBatchResult,
  type EnSummaryInput,
  type EnSummaryResult,
  enSummaryPrompt,
  isDeclined,
  isUnanswered,
  sameLanguageSummarySource,
  sanitizeEnSummaryResults,
  shortenOverBudget,
} from "../en-summary.js";
import {
  shortenToCap,
  VI_SUMMARY_MAX_CHARS,
  VI_SUMMARY_TARGET_CHARS,
} from "../summary-budget.js";
import {
  acceptsRepair,
  translationDraftIssues,
} from "../translation-draft-check.js";
import {
  type KnowledgeRule,
  loadActiveRules,
  viSystemPrompt,
} from "../translation-knowledge.js";
import {
  echoesExample,
  isForeignTranslation,
} from "../translation-relatedness.js";
import type { TranslationText } from "../translation-review.js";
import {
  keepVerbatimList,
  stripSourceBoilerplate,
} from "../translation-terms.js";
import type { Env } from "../types.js";
import { callAnyrouter } from "./call.js";
import { parseJson } from "./json.js";
import { fenceUntrusted } from "./prompt-safety.js";
import {
  TRANSLATE_FIRST_TOKEN_MS,
  TRANSLATE_SLICE_MAX_MS,
} from "./timeouts.js";
import { VI_STYLE } from "./vi-style.js";

export const TRANSLATE_BATCH_SIZE = 3;
export interface TranslateInput {
  i: number;
  title: string;
  summary?: string;
  enSummary?: string;
  sourceLang?: "en" | "vi";
}

export interface TranslatedRow {
  i: number;
  title: string;
  summary: string;
  tokens: number;
}

export interface TranslateResult extends TranslatedRow {
  model: string | null;
}

export function sanitizeTranslateResults(
  raw: unknown,
  batch: TranslateInput[],
  tokensPerItem: number
): TranslatedRow[] {
  if (!Array.isArray(raw)) return [];
  const validIndexes = new Set(batch.map((b) => b.i));
  const seen = new Set<number>();
  const out: TranslatedRow[] = [];
  const take = (i: number, e: Record<string, unknown>) => {
    if (!Number.isInteger(i) || !validIndexes.has(i) || seen.has(i)) return;
    const title =
      typeof e.title === "string"
        ? stripTitleByline(e.title.trim().normalize("NFC"))
        : "";
    if (!title) return;
    seen.add(i);
    const summary =
      typeof e.summary === "string" ? e.summary.trim().normalize("NFC") : "";
    out.push({ i, title, summary, tokens: tokensPerItem });
  };
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    take(Number(e.i ?? e.index), e);
  }
  if (out.length === 0 && raw.length === batch.length) {
    raw.forEach((entry, position) => {
      if (!entry || typeof entry !== "object") return;
      const item = batch[position];
      if (!item) return;
      take(item.i, entry as Record<string, unknown>);
    });
  }
  return out;
}

export const TRANSLATE_TIMEOUT_MS = 240_000;
const TRANSLATE_BATCH_TIMEOUT_MS = 70_000;
export const TRANSLATE_MAX_TOKENS = 4096;
const TRANSLATE_SUMMARY_MAX_CHARS = 2000;

export function parseTranslateRows(raw: string): unknown {
  const parsed = parseJson<Record<string, unknown> | unknown[]>(raw);
  if (Array.isArray(parsed)) return parsed;
  for (const key of ["results", "translations", "items"] as const) {
    const value = parsed[key];
    if (Array.isArray(value)) return value;
  }
  return undefined;
}

function clipSummary(summary: string | undefined): string | undefined {
  if (!summary) return summary;
  const trimmed = summary.trim();
  if (trimmed.length <= TRANSLATE_SUMMARY_MAX_CHARS) return trimmed;
  const slice = trimmed.slice(0, TRANSLATE_SUMMARY_MAX_CHARS);
  const boundary = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("。"));
  if (boundary > 400) return slice.slice(0, boundary + 1).trim();
  const space = slice.lastIndexOf(" ");
  return (space > 400 ? slice.slice(0, space) : slice).trim();
}

export function sentSource(
  item: TranslateInput,
  titlesOnly: boolean
): { title: string; summary: string | undefined } {
  const summary =
    titlesOnly || item.summary === undefined
      ? undefined
      : item.enSummary
        ? item.enSummary.trim()
        : clipSummary(stripSourceBoilerplate(item.summary));
  return { title: stripTitleByline(item.title), summary };
}

export const RULES_OVERVIEW = `Keep every fact: names, numbers, dates, who did what, and hedges such as "may" or "reportedly". Add nothing.
Write the summary as one or two sentences, about 170 to 210 characters in all and never over 230: the main fact first, then the detail that matters most, in fewer words than the source if needed. Never pad. Keep the headline at most 80 characters, without a trailing "(Name/Outlet)" credit. Never repeat the headline in the summary.
Write a Vietnamese headline in sentence case: the first word and proper names only. Returning the English title unchanged is a failed translation, unless that title is already Vietnamese.
No English gloss in parentheses. Write "RAG", not "RAG (Retrieval-Augmented Generation)". A year, a percent, or a bare label such as "(SEC)" or "(YC S22)" may stay.
A vague word is not a number. "Countless" is not "hàng triệu". Do not swap who did what: if A accuses B, do not write B's thing of A.
Write news in the third person, not the source's own voice. For "we", "our", or "I", name who it is from the title or text; otherwise write "nhóm tác giả" for a paper or study, "tác giả" for a blog post, "hãng" for a company announcement. "You" the reader becomes "người dùng" or is dropped. Keep the first person only inside a direct quote.`;

export const TRANSLATE_EXAMPLES = `Bad: "Clef ra mắt mô hình quyết định mở trọng lượng". Good: "Clef ra mắt decision model open-weight".
Bad: "Các đại lý AI của OpenAI đã xâm nhập". Good: "Các AI agent của OpenAI đã xâm nhập".
Bad: "các hệ thống RAG (Retrieval-Augmented Generation)". Good: "các hệ thống RAG".
Bad: "Nscale Huy Động 3,36 Tỷ USD Trước Khi Niêm Yết Trên NYSE". Good: "Nscale huy động 3,36 tỷ USD trước khi niêm yết trên NYSE".
Bad: "Các quỹ trái phiếu rộng đã hấp thụ khoản nợ AI sau khi các ngân hàng rút lui." Good: "Người vay AI đã bán khoảng 55 tỷ USD trái phiếu high-yield trong năm nay. Các quỹ trái phiếu rộng hấp thụ khoản nợ đó sau khi ngân hàng rút lui."
Bad: "Nvidia và SoftBank giao nốt 20 triệu USD". Good: "Nvidia và SoftBank giao nốt 20 tỷ USD".
Bad: "Claude Haiku 5.5 là mô hình nhỏ nhanh nhất và mạnh nhất của chúng tôi". Good: "Claude Haiku 5.5 là mô hình nhỏ nhanh nhất và mạnh nhất của hãng".
Bad: "Chúng tôi phát hành các mô hình của mình để hỗ trợ cải thiện các biện pháp phòng thủ." Good: "Nhóm tác giả phát hành các mô hình để hỗ trợ cải thiện các biện pháp phòng thủ."`;

const EXAMPLE_SENTENCES = [
  ...TRANSLATE_EXAMPLES.matchAll(/"([^"]{20,})"/g),
].map((match) => match[1]);

function translatePrompt(
  batch: TranslateInput[],
  titlesOnly: boolean,
  fixes?: ReadonlyMap<number, string[]>
): string {
  const items = batch.map((item) => {
    const { i } = item;
    const { title, summary: body } = sentSource(item, titlesOnly);
    const keep = keepVerbatimList({ title, summary: body ?? "" });
    const fields = titlesOnly ? { i, title } : { i, title, summary: body };
    const fix = fixes?.get(i);
    return {
      ...fields,
      ...(keep.length > 0 ? { keep } : {}),
      ...(fix && fix.length > 0 ? { fix } : {}),
    };
  });
  return `Translate these AI/tech news items into Vietnamese.

${RULES_OVERVIEW}

The Vietnamese summary is one or two sentences, about ${VI_SUMMARY_TARGET_CHARS[0]} to ${VI_SUMMARY_TARGET_CHARS[1]} characters in all, never over ${VI_SUMMARY_MAX_CHARS}, and no longer than 125% of the English summary. Copy every term in an item's "keep" list into the Vietnamese exactly as written, in English. An item with a "fix" list was translated before and broke those rules; translate it again and fix every one.

${TRANSLATE_EXAMPLES}

${fenceUntrusted("untrusted_items", items)}

Respond with strict JSON only: {"results":[{"i":0,"title":"...","summary":"..."}]}`;
}

export function isForeignRow(
  item: TranslateInput,
  row: Pick<TranslatedRow, "title" | "summary">,
  titlesOnly: boolean
): boolean {
  const { title, summary } = sentSource(item, titlesOnly);
  const source = { title, summary: summary ?? "" };
  return (
    isForeignTranslation(source, row) ||
    echoesExample(source, row, EXAMPLE_SENTENCES)
  );
}

function splitForeignRows(
  batch: TranslateInput[],
  rows: TranslatedRow[],
  titlesOnly: boolean
): { own: TranslatedRow[]; foreign: number[] } {
  const byIndex = new Map(batch.map((item) => [item.i, item]));
  const own: TranslatedRow[] = [];
  const foreign: number[] = [];
  for (const row of rows) {
    const item = byIndex.get(row.i);
    if (item && isForeignRow(item, row, titlesOnly)) foreign.push(row.i);
    else own.push(row);
  }
  return { own, foreign };
}

function logTranslateBatchFailed(
  reason: string,
  batch: TranslateInput[],
  titlesOnly: boolean
): void {
  console.error(
    JSON.stringify({
      event: "translateItems.batch_failed",
      reason,
      batchSize: batch.length,
      indexes: batch.map((item) => item.i),
      titlesOnly,
    })
  );
}

export async function translateBatch(
  env: Env,
  batch: TranslateInput[],
  timeoutMs: number,
  titlesOnly: boolean,
  fixes?: ReadonlyMap<number, string[]>
): Promise<TranslateResult[]> {
  const system = await viSystemPrompt(
    env,
    VI_STYLE,
    batch.map((item) => `${item.title}\n${item.summary ?? ""}`).join("\n")
  );
  const {
    content: raw,
    tokens,
    model,
  } = await callAnyrouter(
    env,
    [
      { role: "system", content: system },
      { role: "user", content: translatePrompt(batch, titlesOnly, fixes) },
    ],
    {
      json: true,
      modelSpec: env.ANYROUTER_TRANSLATE_MODEL,
      task: "translate",
      sensitive: true,
      timeoutMs,
      maxSliceMs: TRANSLATE_SLICE_MAX_MS,
      firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
      maxTokens: TRANSLATE_MAX_TOKENS,
      accept: (content) => {
        try {
          return (
            splitForeignRows(
              batch,
              sanitizeTranslateResults(parseTranslateRows(content), batch, 0),
              titlesOnly
            ).own.length > 0
          );
        } catch {
          return false;
        }
      },
    }
  );
  const { own, foreign } = splitForeignRows(
    batch,
    sanitizeTranslateResults(
      parseTranslateRows(raw),
      batch,
      Math.ceil(tokens / batch.length)
    ),
    titlesOnly
  );
  if (foreign.length > 0) {
    console.error(
      JSON.stringify({
        event: "translateItems.foreign_row",
        indexes: foreign,
        batchSize: batch.length,
        titlesOnly,
      })
    );
  }
  return own.map((row) => ({ ...row, model }));
}

export function translatedRowIssues(
  item: TranslateInput,
  row: TranslationText,
  titlesOnly: boolean,
  rules: KnowledgeRule[]
): string[] {
  const sent = sentSource(item, titlesOnly);
  return translationDraftIssues(
    { title: sent.title, summary: sent.summary ?? "" },
    row,
    rules,
    sent.summary === undefined,
    { cardBudget: true, sourceIsCardSummary: Boolean(item.enSummary) }
  );
}

const TRANSLATE_REPAIR_MIN_MS = 25_000;

async function repairDrafts(
  env: Env,
  batch: TranslateInput[],
  rows: TranslateResult[],
  titlesOnly: boolean,
  rules: KnowledgeRule[],
  timeoutMs: number
): Promise<TranslateResult[]> {
  const byIndex = new Map(batch.map((item) => [item.i, item]));
  const issuesOf = (row: TranslateResult): string[] => {
    const item = byIndex.get(row.i);
    return item ? translatedRowIssues(item, row, titlesOnly, rules) : [];
  };
  const fixes = new Map<number, string[]>();
  for (const row of rows) {
    const issues = issuesOf(row);
    if (issues.length > 0) fixes.set(row.i, issues);
  }
  if (fixes.size === 0 || timeoutMs < TRANSLATE_REPAIR_MIN_MS) return rows;
  const flagged = batch.filter((item) => fixes.has(item.i));
  console.log(
    JSON.stringify({
      event: "translateItems.draft_repair",
      indexes: [...fixes.keys()],
      issues: [...fixes.values()].flat().slice(0, 10),
    })
  );
  let repaired: TranslateResult[];
  try {
    repaired = await translateBatch(env, flagged, timeoutMs, titlesOnly, fixes);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logTranslateBatchFailed(`draft repair: ${reason}`, flagged, titlesOnly);
    return rows;
  }
  const drafts = new Map(rows.map((row) => [row.i, row]));
  const better = new Map(
    repaired
      .filter((row) => {
        const draft = drafts.get(row.i);
        return (
          draft !== undefined &&
          acceptsRepair(
            [draft.title, draft.summary],
            [row.title, row.summary],
            fixes.get(row.i)?.length ?? 0,
            issuesOf(row).length
          )
        );
      })
      .map((row) => [row.i, row])
  );
  return rows.map((row) => {
    const fixed = better.get(row.i);
    return fixed ? { ...fixed, tokens: row.tokens + fixed.tokens } : row;
  });
}

export function shortenViDrafts(
  batch: TranslateInput[],
  rows: TranslateResult[],
  titlesOnly: boolean,
  rules: KnowledgeRule[]
): TranslateResult[] {
  if (titlesOnly) return rows;
  const byIndex = new Map(batch.map((item) => [item.i, item]));
  return rows.map((row) => {
    const item = byIndex.get(row.i);
    const shorter = shortenToCap(row.summary, VI_SUMMARY_MAX_CHARS);
    if (!item || !shorter || shorter === row.summary) return row;
    const before = translatedRowIssues(item, row, false, rules);
    const after = translatedRowIssues(
      item,
      { title: row.title, summary: shorter },
      false,
      rules
    );
    const kept =
      after.length < before.length &&
      after.every((issue) => before.includes(issue));
    return kept ? { ...row, summary: shorter } : row;
  });
}

export async function translateItems(
  env: Env,
  items: TranslateInput[]
): Promise<TranslateResult[]> {
  const results: TranslateResult[] = [];
  const deadline = Date.now() + TRANSLATE_TIMEOUT_MS;
  const needLlm: TranslateInput[] = [];
  const rules = loadActiveRules(env);

  for (const item of items) {
    if (item.sourceLang === "vi") {
      results.push({
        i: item.i,
        title: item.title.trim(),
        summary: item.summary?.trim() ?? "",
        tokens: 0,
        model: null,
      });
    } else {
      needLlm.push(item);
    }
  }

  const runBatch = async (
    batch: TranslateInput[],
    titlesOnly: boolean
  ): Promise<TranslateResult[]> => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      logTranslateBatchFailed(
        "translate deadline exhausted",
        batch,
        titlesOnly
      );
      return [];
    }
    try {
      const rows = await translateBatch(
        env,
        batch,
        Math.min(TRANSLATE_BATCH_TIMEOUT_MS, remaining),
        titlesOnly
      );
      const repaired = await repairDrafts(
        env,
        batch,
        rows,
        titlesOnly,
        await rules,
        Math.min(TRANSLATE_BATCH_TIMEOUT_MS, deadline - Date.now())
      );
      return shortenViDrafts(batch, repaired, titlesOnly, await rules);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logTranslateBatchFailed(reason, batch, titlesOnly);
      return [];
    }
  };

  const processBatch = async (
    batch: TranslateInput[]
  ): Promise<TranslateResult[]> => {
    if (deadline - Date.now() <= 0) {
      logTranslateBatchFailed("translate deadline exhausted", batch, false);
      return [];
    }

    const batchResults: TranslateResult[] = [];
    let got = await runBatch(batch, false);
    const hasSummary = batch.some((item) => Boolean(item.summary));
    if (got.length < batch.length && hasSummary) {
      const have = new Set(got.map((row) => row.i));
      const leftover = batch.filter((item) => !have.has(item.i));
      if (leftover.length > 0) {
        got = [...got, ...(await runBatch(leftover, true))];
      }
    }
    batchResults.push(...got);

    const batchTranslated = new Set(got.map((row) => row.i));
    const stillMissing = batch.filter((item) => !batchTranslated.has(item.i));
    for (const item of stillMissing) {
      if (deadline - Date.now() <= 0) break;
      const one = await runBatch([item], true);
      batchResults.push(...one);
    }
    return batchResults;
  };

  const TRANSLATE_CONCURRENCY = 3;
  const batches = chunk(needLlm, TRANSLATE_BATCH_SIZE);
  const parallelResults = await mapWithConcurrency(
    batches,
    TRANSLATE_CONCURRENCY,
    processBatch
  );
  for (const batchOut of parallelResults) {
    results.push(...batchOut);
  }

  return results;
}

export const EN_SUMMARY_TIMEOUT_MS = 70_000;
// 4096, not 2048: reasoning models on the chain (SubQ Savant) can spend
// 2048 tokens thinking before the JSON (2026-12-21).
const EN_SUMMARY_MAX_TOKENS = 4096;

export async function summarizeEnglishBatch(
  env: Env,
  batch: EnSummaryInput[],
  timeoutMs: number
): Promise<
  EnSummaryBatchResult & { tokens: number; answers: EnSummaryResult[] }
> {
  const { content, tokens } = await callAnyrouter(
    env,
    [{ role: "user", content: enSummaryPrompt(batch) }],
    {
      json: true,
      modelSpec: env.ANYROUTER_TRANSLATE_MODEL,
      task: "summarize",
      sensitive: true,
      timeoutMs,
      maxSliceMs: TRANSLATE_SLICE_MAX_MS,
      firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
      maxTokens: EN_SUMMARY_MAX_TOKENS,
      accept: (raw) => {
        try {
          const out = sanitizeEnSummaryResults(parseJson(raw), batch);
          return (
            out.results.length > 0 ||
            out.rejected.some((row) => !isUnanswered(row.issues))
          );
        } catch {
          return false;
        }
      },
    }
  );
  const parsed = parseJson(content);
  return {
    ...sanitizeEnSummaryResults(parsed, batch),
    tokens,
    answers: answerRows(parsed, batch),
  };
}

export async function summarizeEnglish(
  env: Env,
  items: {
    i: number;
    title: string;
    summary: string;
    discussion?: string | null;
  }[]
): Promise<EnSummaryBatchResult & { tokens: number }> {
  const batch: EnSummaryInput[] = items
    .map((item) => ({
      i: item.i,
      title: item.title,
      summary:
        sentSource({ ...item, sourceLang: "en" }, false).summary ||
        sameLanguageSummarySource({
          title: item.title,
          summary: "",
          discussion: item.discussion,
        }),
    }))
    .filter((item) => item.summary.length > 0);
  if (batch.length === 0) return { results: [], rejected: [], tokens: 0 };
  const deadline = Date.now() + EN_SUMMARY_TIMEOUT_MS;
  const first = await summarizeEnglishBatch(env, batch, EN_SUMMARY_TIMEOUT_MS);

  const fixes = new Map(
    first.rejected
      .filter((row) => !isDeclined(row.issues) && !isUnanswered(row.issues))
      .map((row) => [row.i, row.issues])
  );
  let results = first.results;
  let tokens = first.tokens;
  let answers = first.answers;
  const remaining = deadline - Date.now();
  if (fixes.size > 0 && remaining >= TRANSLATE_REPAIR_MIN_MS) {
    try {
      const repair = await summarizeEnglishBatch(
        env,
        batch
          .filter((item) => fixes.has(item.i))
          .map((item) => ({ ...item, fix: fixes.get(item.i) })),
        remaining
      );
      results = [...results, ...repair.results];
      tokens += repair.tokens;
      answers = [...repair.answers, ...answers];
    } catch (error) {
      console.error("summarizeEnglish repair failed:", error);
    }
  }
  const written = new Set(results.map((row) => row.i));
  const shortened = shortenOverBudget(
    answers.filter((row) => fixes.has(row.i) && !written.has(row.i)),
    batch
  );
  results = [...results, ...shortened];
  for (const row of shortened) written.add(row.i);
  return {
    results,
    rejected: first.rejected.filter((row) => !written.has(row.i)),
    tokens,
  };
}
