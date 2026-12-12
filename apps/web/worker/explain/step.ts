/**
 * The `explain` ingest step (ALGORITHM.md §10f, table `story_explain`,
 * migration 0092). Writes prepared Explain text for the stories the current
 * TL;DR cites, one row per story and language, each language written from its
 * own title and summary. The API shows the rows only while EXPLAIN_ENABLED is
 * "1"; the step writes them whatever the flag says, so the review runs on
 * rows the step really wrote.
 */
import {
  EXPLAIN_PROMPT_VERSION,
  type ExplainRejectReason,
  type ExplainVerdict,
  type StoryExplain,
} from "../../src/lib/explain.js";
import { enSummarySql } from "../en-summary.js";
import { sha256Hex } from "../hash.js";
import { callAnyrouter } from "../llm/call.js";
import { parseJson } from "../llm/json.js";
import {
  TLDR_SLICE_MAX_MS,
  TRANSLATE_FIRST_TOKEN_MS,
} from "../llm/timeouts.js";
import { VI_STYLE } from "../llm/vi-style.js";
import { tldrSnapshotDate } from "../tldr.js";
import { viSystemPrompt } from "../translation-knowledge.js";
import type { Env } from "../types.js";
import { parseStoryExplain } from "./parse.js";
import { EXPLAIN_SYSTEM_EN, explainPrompt } from "./prompt.js";

/** A rejected (NULL) row is tried again this often, up to the attempt cap. */
export const EXPLAIN_RETRY_MS = 6 * 60 * 60 * 1000;
export const EXPLAIN_MAX_ATTEMPTS = 3;
/** The digest cites at most this many stories (`TLDR_MAX_ITEMS`). */
export const EXPLAIN_MAX_TARGETS = 16;
/** LLM calls in one run. About 26 a day in all. */
export const EXPLAIN_MAX_CALLS = 8;
const EXPLAIN_BUDGET_MS = 150_000;
const EXPLAIN_CALL_MIN_MS = 20_000;
const EXPLAIN_MAX_TOKENS = 900;
const SUMMARY_PROMPT_MAX = 1500;

type Lang = "en" | "vi";

export interface ExplainPair {
  itemId: string;
  lang: Lang;
  title: string;
  summary: string;
  /** Vietnamese only: the English text, for names and numbers. */
  reference?: { title: string; summary: string };
  inputHash: string;
}

export interface StoryRow {
  id: string;
  source_lang: string | null;
  title: string | null;
  /** English summary (`enSummarySql`). */
  summary: string | null;
  title_vi: string | null;
  summary_vi: string | null;
}

export interface StoredExplainRow {
  item_id: string;
  lang: Lang;
  input_hash: string;
  has_body: number;
  attempts: number;
  created_at: number;
}

function clean(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/** The story's own text per language. A language with no own title and
 *  summary has none; English never stands in for Vietnamese or back. */
export function storyTexts(row: StoryRow): {
  en: { title: string; summary: string } | null;
  vi: { title: string; summary: string } | null;
} {
  const own = (title: string, summary: string) =>
    title && summary
      ? { title, summary: summary.slice(0, SUMMARY_PROMPT_MAX) }
      : null;
  const sourceVi = row.source_lang === "vi";
  const en = sourceVi ? null : own(clean(row.title), clean(row.summary));
  const vi = own(
    clean(row.title_vi) || (sourceVi ? clean(row.title) : ""),
    clean(row.summary_vi) || (sourceVi ? clean(row.summary) : "")
  );
  return { en, vi };
}

export async function explainInputHash(
  lang: Lang,
  title: string,
  summary: string
): Promise<string> {
  return sha256Hex(`${EXPLAIN_PROMPT_VERSION}\n${lang}\n${title}\n${summary}`);
}

/** The (story, language) pairs of the targets, in bullet order, English
 *  first. Pure but for the hash. */
export async function buildPairs(
  ids: string[],
  rows: StoryRow[]
): Promise<ExplainPair[]> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pairs: ExplainPair[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) continue;
    const { en, vi } = storyTexts(row);
    if (en) {
      pairs.push({
        itemId: id,
        lang: "en",
        ...en,
        inputHash: await explainInputHash("en", en.title, en.summary),
      });
    }
    if (vi) {
      pairs.push({
        itemId: id,
        lang: "vi",
        ...vi,
        ...(en ? { reference: en } : {}),
        inputHash: await explainInputHash("vi", vi.title, vi.summary),
      });
    }
  }
  return pairs;
}

/** No row, a changed input, or a rejected row that is old enough and under
 *  the attempt cap. A written row is left alone. */
export function pairNeedsCall(
  stored: StoredExplainRow | undefined,
  inputHash: string,
  nowMs: number
): boolean {
  if (!stored) return true;
  if (stored.input_hash !== inputHash) return true;
  return (
    !stored.has_body &&
    stored.attempts < EXPLAIN_MAX_ATTEMPTS &&
    nowMs - stored.created_at >= EXPLAIN_RETRY_MS
  );
}

interface Bullet {
  item_ids?: unknown;
}

function bulletIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const bullets = JSON.parse(raw) as unknown;
    if (!Array.isArray(bullets)) return [];
    return (bullets as Bullet[]).flatMap((b) =>
      b && Array.isArray(b.item_ids)
        ? b.item_ids.filter((id): id is string => typeof id === "string")
        : []
    );
  } catch {
    return [];
  }
}

/** The item ids the current snapshot cites, EN bullets then VI, in bullet
 *  order, at most 16: the set the iPhone saves for offline reading. */
export async function loadExplainTargets(
  env: Env,
  nowMs: number
): Promise<string[]> {
  const row = await env.DB.prepare(
    "SELECT bullets_en, bullets_vi FROM tldr_snapshots WHERE date = ?"
  )
    .bind(tldrSnapshotDate(nowMs))
    .first<{ bullets_en: string | null; bullets_vi: string | null }>();
  if (!row) return [];
  const ids = new Set([
    ...bulletIds(row.bullets_en),
    ...bulletIds(row.bullets_vi),
  ]);
  return [...ids].slice(0, EXPLAIN_MAX_TARGETS);
}

async function loadStoryRows(env: Env, ids: string[]): Promise<StoryRow[]> {
  if (ids.length === 0) return [];
  const marks = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.source_lang, i.title, ${enSummarySql("i")} AS summary,
            t.title AS title_vi, t.summary AS summary_vi
       FROM items i
       LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
      WHERE i.id IN (${marks}) AND i.status = 'published'`
  )
    .bind(...ids)
    .all<StoryRow>();
  return results ?? [];
}

async function loadStoredRows(
  env: Env,
  ids: string[]
): Promise<StoredExplainRow[]> {
  if (ids.length === 0) return [];
  const marks = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT item_id, lang, input_hash, body IS NOT NULL AS has_body, attempts, created_at
       FROM story_explain WHERE item_id IN (${marks})`
  )
    .bind(...ids)
    .all<StoredExplainRow>();
  return results ?? [];
}

export type ExplainCall =
  | { kind: "answer"; value: StoryExplain; model: string; tokens: number }
  | { kind: "rejected"; reason: ExplainRejectReason; tokens: number }
  | { kind: "failed"; error: string };

/** One call over the TL;DR chain. A model whose answer fails the parser is a
 *  miss and the chain moves on; when every model missed, the last reason is
 *  the verdict. No answer at all (provider failure) is `failed`: nothing is
 *  written and no attempt is spent. */
export async function callExplain(
  env: Env,
  pair: ExplainPair,
  timeoutMs: number
): Promise<ExplainCall> {
  const source = {
    title: pair.title,
    summary: pair.summary,
    reference: pair.reference,
  };
  let last: ExplainVerdict | null = null;
  try {
    const system =
      pair.lang === "vi"
        ? await viSystemPrompt(
            env,
            VI_STYLE,
            `${pair.title}\n${pair.summary}\n${pair.reference?.title ?? ""}\n${pair.reference?.summary ?? ""}`
          )
        : EXPLAIN_SYSTEM_EN;
    const result = await callAnyrouter(
      env,
      [
        { role: "system", content: system },
        {
          role: "user",
          content: explainPrompt(pair.lang, pair, pair.reference),
        },
      ],
      {
        json: true,
        modelSpec: env.ANYROUTER_TLDR_MODEL,
        task: "tldr",
        sensitive: true,
        timeoutMs,
        maxSliceMs: TLDR_SLICE_MAX_MS,
        firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
        maxTokens: EXPLAIN_MAX_TOKENS,
        accept: (raw) => {
          try {
            last = parseStoryExplain(parseJson(raw), pair.lang, source);
          } catch {
            last = { ok: false, reason: "shape" };
          }
          return last.ok;
        },
      }
    );
    const verdict = parseStoryExplain(
      parseJson(result.content),
      pair.lang,
      source
    );
    if (verdict.ok) {
      return {
        kind: "answer",
        value: verdict.value,
        model: result.model,
        tokens: result.tokens,
      };
    }
    return { kind: "rejected", reason: verdict.reason, tokens: result.tokens };
  } catch (error) {
    const missed = last as ExplainVerdict | null;
    if (missed && !missed.ok) {
      return { kind: "rejected", reason: missed.reason, tokens: 0 };
    }
    return {
      kind: "failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Converges on replay: the row for (story, language) is replaced, and
 *  `attempts` only counts tries of the same input. `created_at` is the time
 *  of the last try, which the retry gate reads. */
async function writeExplain(
  env: Env,
  pair: ExplainPair,
  call: Extract<ExplainCall, { kind: "answer" | "rejected" }>,
  nowMs: number
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO story_explain
       (item_id, lang, body, input_hash, model, attempts, reject_reason, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(item_id, lang) DO UPDATE SET
       body = excluded.body,
       input_hash = excluded.input_hash,
       model = excluded.model,
       attempts = CASE WHEN story_explain.input_hash = excluded.input_hash
                       THEN story_explain.attempts + 1 ELSE 1 END,
       reject_reason = excluded.reject_reason,
       created_at = excluded.created_at`
  )
    .bind(
      pair.itemId,
      pair.lang,
      call.kind === "answer" ? JSON.stringify(call.value) : null,
      pair.inputHash,
      call.kind === "answer" ? call.model : null,
      call.kind === "rejected" ? call.reason : null,
      nowMs
    )
    .run();
}

export interface ExplainPreviewRow {
  item_id: string;
  lang: Lang;
  verdict: "ok" | ExplainRejectReason | "failed";
}

export interface ExplainRunStats {
  written: number;
  rejected: number;
  tokens: number;
  reason: string;
  /** Dry run only: each pair tried and its verdict. */
  preview?: ExplainPreviewRow[];
}

/** The `explain` step. A run with nothing due is two D1 reads and a skip. A
 *  dry run ignores the gate, builds and parses the first pairs, and writes
 *  nothing. */
export async function ensureExplain(
  env: Env,
  opts: { dryRun?: boolean; nowMs?: number } = {}
): Promise<ExplainRunStats> {
  const nowMs = opts.nowMs ?? Date.now();
  const dryRun = opts.dryRun === true;
  const ids = await loadExplainTargets(env, nowMs);
  if (ids.length === 0) {
    return { written: 0, rejected: 0, tokens: 0, reason: "no digest stories" };
  }
  const pairs = await buildPairs(ids, await loadStoryRows(env, ids));
  const stored = new Map(
    (await loadStoredRows(env, ids)).map((r) => [`${r.item_id}:${r.lang}`, r])
  );
  const due = dryRun
    ? pairs
    : pairs.filter((p) =>
        pairNeedsCall(stored.get(`${p.itemId}:${p.lang}`), p.inputHash, nowMs)
      );
  if (due.length === 0) {
    return { written: 0, rejected: 0, tokens: 0, reason: "nothing to write" };
  }

  const deadline = Date.now() + EXPLAIN_BUDGET_MS;
  const stats: ExplainRunStats = {
    written: 0,
    rejected: 0,
    tokens: 0,
    reason: "",
    ...(dryRun ? { preview: [] } : {}),
  };
  let failure: string | null = null;
  for (const pair of due.slice(0, EXPLAIN_MAX_CALLS)) {
    const remaining = deadline - Date.now();
    if (remaining < EXPLAIN_CALL_MIN_MS) break;
    const call = await callExplain(env, pair, remaining);
    if (call.kind === "failed") {
      // Provider trouble, not a verdict on the story: no row, no attempt.
      failure = call.error;
      stats.preview?.push({
        item_id: pair.itemId,
        lang: pair.lang,
        verdict: "failed",
      });
      break;
    }
    stats.tokens += call.tokens;
    if (call.kind === "answer") stats.written++;
    else stats.rejected++;
    stats.preview?.push({
      item_id: pair.itemId,
      lang: pair.lang,
      verdict: call.kind === "answer" ? "ok" : call.reason,
    });
    if (!dryRun) await writeExplain(env, pair, call, nowMs);
  }
  stats.reason = `${due.length} due, ${stats.written} written, ${stats.rejected} rejected${
    failure ? `; model chain unavailable, retry next run` : ""
  }`;
  return stats;
}
