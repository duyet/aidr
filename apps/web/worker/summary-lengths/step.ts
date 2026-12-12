/**
 * The `summary-lengths` ingest step (ALGORITHM.md §9c, table
 * `story_summaries`, migration 0093). Writes the very short and medium
 * versions of a story's card summary, one row per story, language and
 * length, each language written and checked in that language. The English
 * call runs first so the Vietnamese call translates the English versions and
 * the ratio and number checks have something to measure against. The API
 * serves the rows only while SUMMARY_LENGTHS_ENABLED is "1"; the step writes
 * them whatever the flag says.
 */
import type { GeneratedLength } from "../../src/lib/summary-length.js";
import { sha256Hex } from "../hash.js";
import { type IngestContext, LLM_STEP } from "../ingest/context.js";
import { skipUnselectedStep } from "../ingest/mode.js";
import { callAnyrouter } from "../llm/call.js";
import { parseJson } from "../llm/json.js";
import {
  TRANSLATE_FIRST_TOKEN_MS,
  TRANSLATE_SLICE_MAX_MS,
} from "../llm/timeouts.js";
import { sentSource } from "../llm/translate.js";
import { VI_STYLE } from "../llm/vi-style.js";
import { recordStep } from "../run-stats.js";
import { sanitizeError } from "../telemetry-safe.js";
import {
  type KnowledgeRule,
  loadActiveRules,
  viSystemPrompt,
} from "../translation-knowledge.js";
import type { Env } from "../types.js";
import { llmStep } from "../workflow-step.js";
import {
  GENERATED_LENGTHS,
  type LengthVerdict,
  lengthRejection,
  lengthVerdicts,
  parseLengthAnswers,
} from "./parse.js";
import {
  enLengthsPrompt,
  LENGTHS_SYSTEM_EN,
  type LengthsPromptItem,
  lengthFix,
  SUMMARY_LENGTHS_PROMPT_VERSION,
  viLengthsPrompt,
} from "./prompt.js";

export const SUMMARY_LENGTHS_BATCH_SIZE = 4;
/** LLM calls in one run: three batches of one English and one Vietnamese call. */
export const SUMMARY_LENGTHS_MAX_CALLS = 6;
export const SUMMARY_LENGTHS_RETRY_MS = 6 * 60 * 60 * 1000;
export const SUMMARY_LENGTHS_MAX_ATTEMPTS = 3;
export const SUMMARY_LENGTHS_FRESH_SEC = 48 * 60 * 60;
export const SUMMARY_LENGTHS_WINDOW_SEC = 7 * 24 * 60 * 60;
/** Stories older than the fresh window that one run may fill. */
export const SUMMARY_LENGTHS_OLD_PER_RUN = 8;
const STORY_LOAD_LIMIT = 300;
const SOURCE_PROMPT_MAX = 1200;
const BUDGET_MS = 120_000;
const CALL_MIN_MS = 20_000;
const MAX_TOKENS = 1500;

type Lang = "en" | "vi";
type Versions = Partial<Record<GeneratedLength, string>>;

export interface StoryRow {
  id: string;
  title: string;
  source: string | null;
  source_revision: number;
  short_en: string;
  title_vi: string | null;
  short_vi: string | null;
  published_at: number;
}

export interface StoredRow {
  item_id: string;
  lang: Lang;
  length: GeneratedLength;
  input_hash: string;
  body: string | null;
  attempts: number;
  reject_reason: string | null;
  created_at: number;
}

export interface SummaryLengthsPreviewRow {
  item_id: string;
  lang: Lang;
  length: GeneratedLength;
  verdict: "ok" | string;
}

export interface SummaryLengthsStats {
  written: number;
  rejected: number;
  tokens: number;
  calls: number;
  reason: string;
  /** Dry run only: each version tried and its verdict. */
  preview?: SummaryLengthsPreviewRow[];
}

function clean(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function englishSource(row: StoryRow): string {
  const text = sentSource(
    { i: 0, title: row.title, summary: row.source ?? "", sourceLang: "en" },
    false
  ).summary;
  return (text ?? "").slice(0, SOURCE_PROMPT_MAX);
}

export function enInputHash(row: StoryRow): Promise<string> {
  return sha256Hex(
    `${SUMMARY_LENGTHS_PROMPT_VERSION}\nen\n${clean(row.title)}\n${clean(row.short_en)}\n${row.source_revision}`
  );
}

export function viInputHash(
  row: StoryRow,
  length: GeneratedLength,
  english: string
): Promise<string> {
  return sha256Hex(
    `${SUMMARY_LENGTHS_PROMPT_VERSION}\nvi\n${length}\n${clean(row.title_vi)}\n${clean(row.short_vi)}\n${row.source_revision}\n${english}`
  );
}

/** No row, a changed input, or a rejected row that is old enough and under
 * the attempt cap. A written row is left alone. */
export function lengthNeedsCall(
  stored: StoredRow | undefined,
  inputHash: string,
  nowMs: number
): boolean {
  if (!stored) return true;
  if (stored.input_hash !== inputHash) return true;
  return (
    stored.body === null &&
    stored.attempts < SUMMARY_LENGTHS_MAX_ATTEMPTS &&
    nowMs - stored.created_at >= SUMMARY_LENGTHS_RETRY_MS
  );
}

function storedKey(id: string, lang: Lang, length: GeneratedLength): string {
  return `${id}:${lang}:${length}`;
}

async function loadStories(env: Env, nowSec: number): Promise<StoryRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.title, i.summary AS source, i.source_revision,
            i.summary_en AS short_en, t.title AS title_vi,
            t.summary AS short_vi, i.published_at
       FROM items i
       LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
      WHERE i.status = 'published' AND i.source_lang != 'vi'
        AND i.published_at >= ?
        AND i.summary_en IS NOT NULL AND i.summary_en != ''
        AND i.summary_en_revision = i.source_revision
      ORDER BY (i.published_at >= ?) DESC, i.rank_score DESC
      LIMIT ${STORY_LOAD_LIMIT}`
  )
    .bind(
      nowSec - SUMMARY_LENGTHS_WINDOW_SEC,
      nowSec - SUMMARY_LENGTHS_FRESH_SEC
    )
    .all<StoryRow>();
  return results ?? [];
}

async function loadStored(env: Env, nowSec: number): Promise<StoredRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.item_id, s.lang, s.length, s.input_hash, s.body, s.attempts,
            s.reject_reason, s.created_at
       FROM story_summaries s JOIN items i ON i.id = s.item_id
      WHERE i.published_at >= ?`
  )
    .bind(nowSec - SUMMARY_LENGTHS_WINDOW_SEC)
    .all<StoredRow>();
  return results ?? [];
}

/** The stories that need a call, fresh ones first, then at most
 * `SUMMARY_LENGTHS_OLD_PER_RUN` older ones. A story needs a call when its
 * English versions are due, or its Vietnamese ones are against the English
 * text stored now. */
export async function dueStories(
  stories: readonly StoryRow[],
  stored: ReadonlyMap<string, StoredRow>,
  nowMs: number
): Promise<StoryRow[]> {
  const freshAfter = Math.floor(nowMs / 1000) - SUMMARY_LENGTHS_FRESH_SEC;
  const fresh: StoryRow[] = [];
  const old: StoryRow[] = [];
  for (const row of stories) {
    const enHash = await enInputHash(row);
    let due = GENERATED_LENGTHS.some((length) =>
      lengthNeedsCall(
        stored.get(storedKey(row.id, "en", length)),
        enHash,
        nowMs
      )
    );
    if (!due && clean(row.title_vi) && clean(row.short_vi)) {
      for (const length of GENERATED_LENGTHS) {
        const en = stored.get(storedKey(row.id, "en", length));
        if (!en || en.input_hash !== enHash || en.body === null) continue;
        const hash = await viInputHash(row, length, en.body);
        if (
          lengthNeedsCall(
            stored.get(storedKey(row.id, "vi", length)),
            hash,
            nowMs
          )
        ) {
          due = true;
          break;
        }
      }
    }
    if (!due) continue;
    (row.published_at >= freshAfter ? fresh : old).push(row);
  }
  return [...fresh, ...old.slice(0, SUMMARY_LENGTHS_OLD_PER_RUN)];
}

type ModelCall =
  | { kind: "answer"; content: string; model: string; tokens: number }
  | { kind: "failed"; error: string };

async function callModel(
  env: Env,
  lang: Lang,
  prompt: string,
  systemText: string,
  requested: ReadonlySet<number>,
  timeoutMs: number
): Promise<ModelCall> {
  try {
    const system =
      lang === "vi"
        ? await viSystemPrompt(env, VI_STYLE, systemText)
        : LENGTHS_SYSTEM_EN;
    const result = await callAnyrouter(
      env,
      [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      {
        json: true,
        modelSpec: env.ANYROUTER_TRANSLATE_MODEL,
        task: lang === "vi" ? "translate" : "summarize",
        sensitive: true,
        timeoutMs,
        maxSliceMs: TRANSLATE_SLICE_MAX_MS,
        firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
        maxTokens: MAX_TOKENS,
        accept: (raw) => {
          try {
            return parseLengthAnswers(parseJson(raw), requested).size > 0;
          } catch {
            return false;
          }
        },
      }
    );
    return {
      kind: "answer",
      content: result.content,
      model: result.model,
      tokens: result.tokens,
    };
  } catch (error) {
    return {
      kind: "failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Converges on replay: the row for (story, language, length) is replaced,
 * and `attempts` only counts tries of the same input. `created_at` is the
 * time of the last try, which the retry gate reads. A new input clears the
 * repair marks, since they belonged to the old text. */
async function writeRow(
  env: Env,
  write: {
    itemId: string;
    lang: Lang;
    length: GeneratedLength;
    verdict: LengthVerdict;
    inputHash: string;
    model: string;
  },
  nowMs: number
): Promise<void> {
  const { verdict } = write;
  await env.DB.prepare(
    `INSERT INTO story_summaries
       (item_id, lang, length, body, input_hash, prompt_version, model, attempts, reject_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(item_id, lang, length) DO UPDATE SET
       body = excluded.body,
       input_hash = excluded.input_hash,
       prompt_version = excluded.prompt_version,
       model = excluded.model,
       attempts = CASE WHEN story_summaries.input_hash = excluded.input_hash
                       THEN story_summaries.attempts + 1 ELSE 1 END,
       reject_reason = excluded.reject_reason,
       repaired_at = CASE WHEN story_summaries.input_hash = excluded.input_hash
                          THEN story_summaries.repaired_at ELSE NULL END,
       hidden_at = CASE WHEN story_summaries.input_hash = excluded.input_hash
                        THEN story_summaries.hidden_at ELSE NULL END,
       created_at = excluded.created_at`
  )
    .bind(
      write.itemId,
      write.lang,
      write.length,
      verdict.ok ? verdict.text : null,
      write.inputHash,
      SUMMARY_LENGTHS_PROMPT_VERSION,
      verdict.ok ? write.model : null,
      verdict.ok ? null : verdict.reason,
      nowMs
    )
    .run();
}

interface LangWork {
  row: StoryRow;
  want: GeneratedLength[];
  hashes: Record<GeneratedLength, string>;
  fix: Partial<Record<GeneratedLength, string[]>>;
}

function fixFor(
  stored: StoredRow | undefined,
  hash: string
): string[] | undefined {
  return stored && stored.input_hash === hash && stored.body === null
    ? lengthFix(stored.reject_reason)
    : undefined;
}

function mergedFix(work: LangWork): string[] | undefined {
  const all = [...new Set(Object.values(work.fix).flat())];
  return all.length > 0 ? all : undefined;
}

export async function ensureSummaryLengths(
  env: Env,
  opts: { dryRun?: boolean; nowMs?: number; rules?: KnowledgeRule[] } = {}
): Promise<SummaryLengthsStats> {
  const nowMs = opts.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const dryRun = opts.dryRun === true;
  const stories = await loadStories(env, nowSec);
  const stored = new Map(
    (await loadStored(env, nowSec)).map((r) => [
      storedKey(r.item_id, r.lang, r.length),
      r,
    ])
  );
  const due = await dueStories(stories, stored, nowMs);
  const stats: SummaryLengthsStats = {
    written: 0,
    rejected: 0,
    tokens: 0,
    calls: 0,
    reason: "",
    ...(dryRun ? { preview: [] } : {}),
  };
  if (due.length === 0) {
    stats.reason = "nothing to write";
    return stats;
  }
  const rules = opts.rules ?? (await loadActiveRules(env));
  const deadline = Date.now() + BUDGET_MS;
  let failure: string | null = null;

  const record = async (
    row: StoryRow,
    lang: Lang,
    length: GeneratedLength,
    verdict: LengthVerdict,
    inputHash: string,
    model: string
  ) => {
    if (verdict.ok) stats.written++;
    else stats.rejected++;
    stats.preview?.push({
      item_id: row.id,
      lang,
      length,
      verdict: verdict.ok ? "ok" : verdict.reason,
    });
    if (!dryRun) {
      await writeRow(
        env,
        { itemId: row.id, lang, length, verdict, inputHash, model },
        nowMs
      );
    }
  };

  for (
    let offset = 0;
    offset < due.length && !failure;
    offset += SUMMARY_LENGTHS_BATCH_SIZE
  ) {
    const batch = due.slice(offset, offset + SUMMARY_LENGTHS_BATCH_SIZE);
    const english = new Map<string, Versions>();
    const enWork: LangWork[] = [];
    for (const row of batch) {
      const hash = await enInputHash(row);
      const versions: Versions = {};
      const want: GeneratedLength[] = [];
      const fix: LangWork["fix"] = {};
      for (const length of GENERATED_LENGTHS) {
        const key = storedKey(row.id, "en", length);
        const rowStored = stored.get(key);
        if (rowStored?.input_hash === hash && rowStored.body) {
          versions[length] = rowStored.body;
        }
        if (lengthNeedsCall(rowStored, hash, nowMs)) {
          want.push(length);
          fix[length] = fixFor(rowStored, hash);
        }
      }
      english.set(row.id, versions);
      if (want.length > 0) {
        enWork.push({
          row,
          want,
          hashes: { very_short: hash, medium: hash },
          fix,
        });
      }
    }

    if (enWork.length > 0) {
      const remaining = deadline - Date.now();
      if (stats.calls >= SUMMARY_LENGTHS_MAX_CALLS || remaining < CALL_MIN_MS) {
        break;
      }
      const items: LengthsPromptItem[] = enWork.map((work, i) => ({
        i,
        title: clean(work.row.title),
        short: clean(work.row.short_en),
        source: englishSource(work.row),
        want: work.want,
        fix: mergedFix(work),
      }));
      stats.calls++;
      const call = await callModel(
        env,
        "en",
        enLengthsPrompt(items),
        "",
        new Set(items.map((item) => item.i)),
        remaining
      );
      if (call.kind === "failed") {
        failure = call.error;
        break;
      }
      stats.tokens += call.tokens;
      const answers = parseLengthAnswers(
        parseJson(call.content),
        new Set(items.map((item) => item.i))
      );
      for (const [i, work] of enWork.entries()) {
        const source = `${clean(work.row.title)}\n${englishSource(work.row)}`;
        const verdicts = lengthVerdicts(
          answers.get(i),
          work.want,
          (length, text) =>
            lengthRejection({
              lang: "en",
              length,
              text,
              title: clean(work.row.title),
              short: clean(work.row.short_en),
              source,
            })
        );
        for (const length of work.want) {
          const verdict = verdicts[length];
          if (!verdict) continue;
          if (verdict.ok) {
            english.set(work.row.id, {
              ...english.get(work.row.id),
              [length]: verdict.text,
            });
          }
          await record(
            work.row,
            "en",
            length,
            verdict,
            work.hashes[length],
            call.model
          );
        }
      }
    }

    const viWork: LangWork[] = [];
    for (const row of batch) {
      if (!clean(row.title_vi) || !clean(row.short_vi)) continue;
      const en = english.get(row.id) ?? {};
      const want: GeneratedLength[] = [];
      const hashes = {} as Record<GeneratedLength, string>;
      const fix: LangWork["fix"] = {};
      for (const length of GENERATED_LENGTHS) {
        const text = en[length];
        if (!text) continue;
        const hash = await viInputHash(row, length, text);
        const rowStored = stored.get(storedKey(row.id, "vi", length));
        if (lengthNeedsCall(rowStored, hash, nowMs)) {
          want.push(length);
          hashes[length] = hash;
          fix[length] = fixFor(rowStored, hash);
        }
      }
      if (want.length > 0) viWork.push({ row, want, hashes, fix });
    }
    if (viWork.length === 0) continue;
    const remaining = deadline - Date.now();
    if (stats.calls >= SUMMARY_LENGTHS_MAX_CALLS || remaining < CALL_MIN_MS) {
      break;
    }
    const items: LengthsPromptItem[] = viWork.map((work, i) => ({
      i,
      title: clean(work.row.title_vi),
      short: clean(work.row.short_vi),
      english: english.get(work.row.id),
      want: work.want,
      fix: mergedFix(work),
    }));
    stats.calls++;
    const call = await callModel(
      env,
      "vi",
      viLengthsPrompt(items),
      items.map((item) => `${item.title}\n${item.short}`).join("\n"),
      new Set(items.map((item) => item.i)),
      remaining
    );
    if (call.kind === "failed") {
      failure = call.error;
      break;
    }
    stats.tokens += call.tokens;
    const answers = parseLengthAnswers(
      parseJson(call.content),
      new Set(items.map((item) => item.i))
    );
    for (const [i, work] of viWork.entries()) {
      const en = english.get(work.row.id) ?? {};
      const verdicts = lengthVerdicts(
        answers.get(i),
        work.want,
        (length, text) =>
          lengthRejection({
            lang: "vi",
            length,
            text,
            title: clean(work.row.title_vi),
            short: clean(work.row.short_vi),
            source: `${en[length] ?? ""}\n${clean(work.row.title_vi)}`,
            english: en[length],
            rules,
          })
      );
      for (const length of work.want) {
        const verdict = verdicts[length];
        if (!verdict) continue;
        await record(
          work.row,
          "vi",
          length,
          verdict,
          work.hashes[length],
          call.model
        );
      }
    }
  }

  stats.reason = `${due.length} due, ${stats.written} written, ${stats.rejected} rejected${
    failure ? "; model chain unavailable, retry next run" : ""
  }`;
  return stats;
}

/** Runs the step, or its dry-run twin `summary-lengths-preview`, which
 * builds and parses the first stories and writes nothing. Never breaks the
 * ingest run. Returns the tokens spent. */
export async function generateSummaryLengths(
  ctx: IngestContext
): Promise<number> {
  const { step, env, runId, steps, mode } = ctx;
  const live = mode.steps === null || mode.steps.includes("summary-lengths");
  const previewSelected =
    mode.steps?.includes("summary-lengths-preview") === true;
  if (!live && !previewSelected) {
    skipUnselectedStep(ctx, "summary-lengths");
    return 0;
  }
  const dry = mode.dryRun || !live;
  const name = dry ? "summary-lengths-preview" : "summary-lengths";
  const stats = await llmStep(
    step,
    env,
    runId,
    name,
    { written: 0, tokens: 0, reason: `${name} step failed` },
    async () => {
      try {
        const result = await ensureSummaryLengths(env, { dryRun: dry });
        const verdicts = (result.preview ?? [])
          .map(
            (p) => `${p.item_id.slice(0, 8)}/${p.lang}/${p.length}=${p.verdict}`
          )
          .join(" ");
        return {
          written: result.written,
          tokens: result.tokens,
          reason: verdicts ? `${result.reason}: ${verdicts}` : result.reason,
        };
      } catch (error) {
        console.error(`${name} step failed:`, error);
        return {
          written: 0,
          tokens: 0,
          reason: sanitizeError(error)?.message ?? `${name} failed`,
        };
      }
    },
    { config: LLM_STEP }
  );
  recordStep(
    steps,
    name,
    stats.written > 0 ? "generated" : "skipped",
    dry ? `dry run, nothing written: ${stats.reason}` : stats.reason
  );
  return stats.tokens;
}
