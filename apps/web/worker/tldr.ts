import { dayBoundsSec } from "../src/lib/day-archive.js";
import { stripTitleMarker } from "../src/lib/plain-text.js";
import { selectEdition } from "./digest/select.js";
import { sha256Hex } from "./hash.js";
import { generateTldr, type TldrBullet } from "./llm/tldr.js";
import { getLocalHourAndDate } from "./subscribe/send.js";
import { AUDIENCE_TIMEZONE, toEpochSeconds } from "./time.js";
import {
  isEnglishOnlyViTldr,
  itemsHaveTitleVi,
  needsViTitleFallback,
} from "./tldr-lang.js";
import { loadActiveRules } from "./translation-knowledge.js";
import { stripSourceBoilerplate } from "./translation-terms.js";
import type { Env } from "./types.js";

export const TLDR_REFRESH_MS = 3 * 60 * 60 * 1000;

export const TLDR_INPUT_MAX_ATTEMPTS = 3;

export const TLDR_PROMPT_VERSION = "1";

export const TLDR_MAX_ITEMS = 16;
const TLDR_CANDIDATE_LIMIT = 300;

export interface ItemRow {
  id: string;
  source_id: string;
  title: string;
  summary: string | null;
  title_vi: string | null;
  llm_importance: number | null;
}

const TOP_ITEMS_SQL = `SELECT i.id, i.source_id, i.title, i.summary, i.llm_importance, tr.title AS title_vi
     FROM items i
     LEFT JOIN translations tr ON tr.item_id = i.id AND tr.lang = 'vi'
     WHERE i.status = 'published' AND i.published_at >= ? AND i.published_at < ?
     ORDER BY i.rank_score DESC
     LIMIT ${TLDR_CANDIDATE_LIMIT}`;

export function buildTopItemsQuery(
  nowMs: number,
  date: string = tldrSnapshotDate(nowMs)
): {
  sql: string;
  since: number;
  until: number;
} {
  const until = dayBoundsSec(date).end;
  return {
    sql: TOP_ITEMS_SQL,
    since: Math.min(toEpochSeconds(nowMs), until) - 24 * 60 * 60,
    until,
  };
}

async function loadTopItems(
  env: Env,
  nowMs: number,
  date: string
): Promise<ItemRow[]> {
  const { sql, since, until } = buildTopItemsQuery(nowMs, date);
  const { results } = await env.DB.prepare(sql)
    .bind(since, until)
    .all<ItemRow>();
  return selectEdition(results ?? [], { limit: TLDR_MAX_ITEMS });
}

export function tldrSnapshotDate(nowMs: number = Date.now()): string {
  return getLocalHourAndDate(nowMs, AUDIENCE_TIMEZONE).date;
}

export function shouldPersistTldr(result: {
  bullets_en: unknown[];
  bullets_vi: unknown[];
}): boolean {
  return result.bullets_en.length > 0 || result.bullets_vi.length > 0;
}

export function usefulTldrFloor(itemCount: number): number {
  if (itemCount < 2) return Math.max(0, itemCount);
  return Math.min(8, itemCount);
}

export function isThinTldr(
  result: { bullets_en: unknown[]; bullets_vi: unknown[] },
  itemCount: number
): boolean {
  const count = Math.max(result.bullets_en.length, result.bullets_vi.length);
  return count < usefulTldrFloor(itemCount);
}

function parseStoredBullets(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function shouldRefreshExistingSnapshot(opts: {
  existing:
    | {
        created_at: number;
        bullets_en: unknown[];
        bullets_vi: unknown[];
      }
    | null
    | undefined;
  itemCount: number;
  nowMs: number;
  refreshMs?: number;
  hasTitleVi?: boolean;
}): boolean {
  if (!opts.existing) return true;
  if (snapshotNeedsRebuild(opts.existing, opts.itemCount, opts.hasTitleVi))
    return true;
  return (
    opts.nowMs - (opts.existing.created_at ?? 0) >=
    (opts.refreshMs ?? TLDR_REFRESH_MS)
  );
}

function snapshotNeedsRebuild(
  existing: { bullets_en: unknown[]; bullets_vi: unknown[] },
  itemCount: number,
  hasTitleVi = false
): boolean {
  if (isThinTldr(existing, itemCount)) return true;
  if (existing.bullets_en.length > 0 && existing.bullets_vi.length === 0) {
    return true;
  }
  return hasTitleVi && isEnglishOnlyViTldr(existing.bullets_vi);
}

export function fallbackTldrFromItems(
  items: Array<{ id: string; title: string; title_vi?: string | null }>
): { bullets_en: TldrBullet[]; bullets_vi: TldrBullet[] } {
  const bullets_en: TldrBullet[] = [];
  const bullets_vi: TldrBullet[] = [];
  for (const item of items) {
    const title = item.title.trim();
    if (!title) continue;
    bullets_en.push({ text: title, item_ids: [item.id] });
    const vi = item.title_vi?.trim() || title;
    bullets_vi.push({ text: vi, item_ids: [item.id] });
  }
  return { bullets_en, bullets_vi };
}

interface TldrRunStats {
  generated: boolean;
  kept?: boolean;
  tokens: number;
  reason: string;
}

interface StoredTldr {
  date: string;
  created_at: number;
  bullets_en: string | null;
  bullets_vi: string | null;
  fallback: number | null;
  input_hash: string | null;
  input_attempts: number | null;
}

async function tldrInputHash(env: Env, rows: ItemRow[]): Promise<string> {
  const rules = (await loadActiveRules(env)).map(
    ({ id, kind, source_term, vi_term, bad_vi, note }) => [
      id,
      kind,
      source_term,
      vi_term,
      bad_vi,
      note,
    ]
  );
  return sha256Hex(
    JSON.stringify([
      TLDR_PROMPT_VERSION,
      env.ANYROUTER_TLDR_MODEL ?? env.ANYROUTER_MODEL ?? "",
      cleanTldrRows(rows).map((row) => [
        row.id,
        row.title,
        row.summary,
        row.title_vi,
      ]),
      rules,
    ])
  );
}

async function loadStoredTldr(
  env: Env,
  date: string
): Promise<StoredTldr | null> {
  return env.DB.prepare(
    "SELECT date, created_at, bullets_en, bullets_vi, fallback, input_hash, input_attempts FROM tldr_snapshots WHERE date = ?"
  )
    .bind(date)
    .first<StoredTldr>();
}

function keepsModelDigest(
  composed: Extract<ComposedTldr, { ok: true }>,
  existing: StoredTldr | null,
  results: ItemRow[]
): boolean {
  if (!composed.degraded || existing?.fallback !== 0) return false;
  return !snapshotNeedsRebuild(
    {
      bullets_en: parseStoredBullets(existing.bullets_en),
      bullets_vi: parseStoredBullets(existing.bullets_vi),
    },
    results.length,
    itemsHaveTitleVi(results)
  );
}

export async function ensureDailyTldr(env: Env): Promise<TldrRunStats> {
  const nowMs = Date.now();
  const date = tldrSnapshotDate(nowMs);

  const existing = await loadStoredTldr(env, date);

  const results = await loadTopItems(env, nowMs, date);

  const existingParsed = existing
    ? {
        created_at: existing.created_at ?? 0,
        bullets_en: parseStoredBullets(existing.bullets_en),
        bullets_vi: parseStoredBullets(existing.bullets_vi),
      }
    : null;

  if (
    !shouldRefreshExistingSnapshot({
      existing: existingParsed,
      itemCount: results.length,
      nowMs,
      hasTitleVi: itemsHaveTitleVi(results),
    })
  ) {
    const age = nowMs - (existingParsed?.created_at ?? 0);
    return {
      generated: false,
      tokens: 0,
      reason: `snapshot for ${date} is ${Math.round(age / 60000)}m old`,
    };
  }

  if (results.length === 0)
    return {
      generated: false,
      tokens: 0,
      reason: "no published items in window",
    };

  const inputHash = await tldrInputHash(env, results);
  const sameInput = existing?.input_hash === inputHash;
  const attempts = existing?.input_attempts ?? 0;
  if (existing && sameInput) {
    const rebuild = snapshotNeedsRebuild(
      existingParsed ?? { bullets_en: [], bullets_vi: [] },
      results.length,
      itemsHaveTitleVi(results)
    );
    if (!rebuild || attempts >= TLDR_INPUT_MAX_ATTEMPTS) {
      return {
        generated: false,
        tokens: 0,
        reason: rebuild
          ? `input unchanged after ${attempts} attempts for ${date}`
          : `input unchanged for ${date}`,
      };
    }
  }

  const composed = await composeTldr(env, results);
  if (!composed.ok) return composed.stats;

  if (keepsModelDigest(composed, existing, results)) {
    await env.DB.prepare(
      "UPDATE tldr_snapshots SET created_at = ? WHERE date = ?"
    )
      .bind(Date.now(), date)
      .run();
    return {
      generated: false,
      kept: true,
      tokens: composed.tokens,
      reason: `kept model digest: ${composed.degraded}`,
    };
  }

  await writeSnapshot(
    env,
    date,
    composed,
    inputHash,
    sameInput ? attempts + 1 : 1
  );

  return {
    generated: true,
    tokens: composed.tokens,
    reason: composeReason(composed),
  };
}

async function writeSnapshot(
  env: Env,
  date: string,
  composed: Extract<ComposedTldr, { ok: true }>,
  inputHash: string,
  attempts: number
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at, fallback, input_hash, input_attempts)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       bullets_en = excluded.bullets_en,
       bullets_vi = excluded.bullets_vi,
       created_at = excluded.created_at,
       fallback = excluded.fallback,
       input_hash = excluded.input_hash,
       input_attempts = excluded.input_attempts`
  )
    .bind(
      date,
      JSON.stringify(composed.bullets_en),
      JSON.stringify(composed.bullets_vi),
      Date.now(),
      composed.degraded ? 1 : 0,
      inputHash,
      attempts
    )
    .run();
}

type ComposedTldr =
  | {
      ok: true;
      bullets_en: TldrBullet[];
      bullets_vi: TldrBullet[];
      tokens: number;
      persistReason?: string;
      degraded?: string;
      viFallback?: string;
    }
  | { ok: false; stats: TldrRunStats };

function composeReason(composed: Extract<ComposedTldr, { ok: true }>): string {
  return (
    composed.persistReason ??
    `generated ${composed.bullets_en.length + composed.bullets_vi.length} bullets`
  );
}

export function cleanTldrRows<T extends ItemRow>(rows: T[]): T[] {
  return rows.map((row) => ({
    ...row,
    title: stripTitleMarker(row.title),
    title_vi:
      row.title_vi == null ? row.title_vi : stripTitleMarker(row.title_vi),
    summary:
      row.summary == null ? row.summary : stripSourceBoilerplate(row.summary),
  }));
}

async function composeTldr(env: Env, rows: ItemRow[]): Promise<ComposedTldr> {
  const results = cleanTldrRows(rows);
  const tldr = await generateTldr(
    env,
    results.map((row) => ({
      id: row.id,
      title: row.title,
      summary: row.summary ?? undefined,
      title_vi: row.title_vi ?? undefined,
    }))
  );

  let bullets_en = tldr.bullets_en;
  let bullets_vi = tldr.bullets_vi;
  let persistReason: string | undefined;
  let degraded: string | undefined;
  let viFallback: string | undefined;

  if (isThinTldr(tldr, results.length)) {
    const fallback = fallbackTldrFromItems(results);
    if (!shouldPersistTldr(fallback)) {
      const detail = tldr.error ?? "returned no bullets";
      console.error(`generateTldr produced no persistable bullets: ${detail}`);
      return {
        ok: false,
        stats: {
          generated: false,
          tokens: tldr.tokens,
          reason: `LLM failed: ${detail}`,
        },
      };
    }
    bullets_en = fallback.bullets_en;
    bullets_vi = fallback.bullets_vi;
    degraded = `LLM thin (${tldr.error ?? `${Math.max(tldr.bullets_en.length, tldr.bullets_vi.length)} bullets`})`;
    persistReason = `${degraded}; persisted ${fallback.bullets_en.length} title-fallback bullets`;
    console.error(persistReason);
  } else if (needsViTitleFallback(tldr.bullets_vi, results)) {
    const fallback = fallbackTldrFromItems(results);
    bullets_vi = fallback.bullets_vi;
    viFallback = "LLM VI was English-only";
    persistReason = `${viFallback}; persisted ${fallback.bullets_vi.length} title_vi fallback bullets`;
    console.error(persistReason);
  }

  return {
    ok: true,
    bullets_en,
    bullets_vi,
    tokens: tldr.tokens,
    persistReason,
    degraded,
    viFallback,
  };
}

export interface TldrPreview extends TldrRunStats {
  date: string;
  itemCount: number;
  bullets_en: TldrBullet[];
  bullets_vi: TldrBullet[];
}

export async function previewDailyTldr(env: Env): Promise<TldrPreview> {
  const nowMs = Date.now();
  const date = tldrSnapshotDate(nowMs);
  const results = await loadTopItems(env, nowMs, date);
  const empty = {
    date,
    itemCount: results.length,
    bullets_en: [],
    bullets_vi: [],
  };
  if (results.length === 0) {
    return {
      ...empty,
      generated: false,
      tokens: 0,
      reason: "no published items in window",
    };
  }
  const composed = await composeTldr(env, results);
  if (!composed.ok) return { ...empty, ...composed.stats };
  const existing = await loadStoredTldr(env, date);
  if (existing && keepsModelDigest(composed, existing, results)) {
    return {
      ...empty,
      generated: false,
      kept: true,
      tokens: composed.tokens,
      reason: `preview: kept model digest: ${composed.degraded}`,
      bullets_en: parseStoredBullets(existing.bullets_en) as TldrBullet[],
      bullets_vi: parseStoredBullets(existing.bullets_vi) as TldrBullet[],
    };
  }
  return {
    ...empty,
    generated: true,
    tokens: composed.tokens,
    reason: `preview: ${composeReason(composed)}`,
    bullets_en: composed.bullets_en,
    bullets_vi: composed.bullets_vi,
  };
}

function notModelDigest(
  composed: Extract<ComposedTldr, { ok: true }>,
  itemCount: number
): string | undefined {
  if (composed.degraded) return composed.degraded;
  if (composed.viFallback) return composed.viFallback;
  const floor = usefulTldrFloor(itemCount);
  if (composed.bullets_en.length < floor)
    return `EN has ${composed.bullets_en.length} bullets`;
  if (composed.bullets_vi.length < floor)
    return `VI has ${composed.bullets_vi.length} bullets`;
  if (isEnglishOnlyViTldr(composed.bullets_vi)) return "VI is English-only";
  return undefined;
}

export interface TldrRegenerateResult extends TldrPreview {
  written: boolean;
}

export async function regenerateDailyTldr(
  env: Env,
  date: string,
  opts: { dryRun?: boolean } = {}
): Promise<TldrRegenerateResult> {
  const results = await loadTopItems(env, Date.now(), date);
  const empty = {
    date,
    itemCount: results.length,
    bullets_en: [],
    bullets_vi: [],
    written: false,
  };
  const unchanged = "stored row unchanged";
  if (results.length === 0) {
    return {
      ...empty,
      generated: false,
      tokens: 0,
      reason: `no published items in window; ${unchanged}`,
    };
  }
  const composed = await composeTldr(env, results);
  if (!composed.ok) {
    return {
      ...empty,
      ...composed.stats,
      reason: `${composed.stats.reason}; ${unchanged}`,
    };
  }
  const notModel = notModelDigest(composed, results.length);
  if (notModel) {
    return {
      ...empty,
      generated: false,
      tokens: composed.tokens,
      reason: `not a model digest: ${notModel}; ${unchanged}`,
    };
  }
  if (!opts.dryRun) {
    await writeSnapshot(
      env,
      date,
      composed,
      await tldrInputHash(env, results),
      1
    );
  }
  return {
    ...empty,
    generated: true,
    written: !opts.dryRun,
    tokens: composed.tokens,
    reason: `${opts.dryRun ? "dry run: would write" : "wrote"} model digest, ${composeReason(composed)}`,
    bullets_en: composed.bullets_en,
    bullets_vi: composed.bullets_vi,
  };
}

const PREVIEW_BULLETS = 3;
const PREVIEW_TEXT = 160;

export function summarizeTldrPreview(preview: {
  bullets_en: TldrBullet[];
  bullets_vi: TldrBullet[];
}): { bullets: number; en: string[]; vi: string[] } {
  const head = (bullets: TldrBullet[]) =>
    bullets.slice(0, PREVIEW_BULLETS).map((b) => b.text.slice(0, PREVIEW_TEXT));
  return {
    bullets: Math.max(preview.bullets_en.length, preview.bullets_vi.length),
    en: head(preview.bullets_en),
    vi: head(preview.bullets_vi),
  };
}
