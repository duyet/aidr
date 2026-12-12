import { stripTitleMarker } from "../src/lib/plain-text.js";
import {
  lastClosedWeek,
  shiftWeek,
  weekBounds,
  weekIssue,
} from "../src/lib/week.js";
import { isProviderFailure } from "./bugsink.js";
import { topBullets } from "./digest/edition.js";
import { callAnyrouter } from "./llm/call.js";
import { parseJson } from "./llm/json.js";
import { TLDR_SLICE_MAX_MS, TRANSLATE_FIRST_TOKEN_MS } from "./llm/timeouts.js";
import { VI_STYLE } from "./llm/vi-style.js";
import {
  rankScoreWithoutBreaking,
  rowRankSignals,
  storyCategory,
} from "./ranking.js";
import { pickDiverse } from "./source-diversity.js";
import { looksVietnamese } from "./tldr-lang.js";
import { viSystemPrompt } from "./translation-knowledge.js";
import { stripSourceBoilerplate } from "./translation-terms.js";
import type { Env } from "./types.js";

export const WEEKLY_MAX_STORIES = 10;
const WEEKLY_WINDOW_CANDIDATES = 60;
export const WEEKLY_RETRY_MS = 6 * 60 * 60 * 1000;
const WEEKLY_BACKFILL_WEEKS = 4;
const WEEKLY_TIMEOUT_MS = 200_000;
const WEEKLY_PASSES = 2;
const WEEKLY_PASS_MIN_MS = 30_000;
const WEEKLY_MAX_TOKENS = 4096;
const EDITION_DAY_BOOST = 0.25;
const EDITION_DAY_CAP = 3;
const EDITION_TOP_BOOST = 0.15;
const LINE_MAX = 260;
const INTRO_MAX = 700;
const AUDIENCE_UTC_OFFSET = "+07:00";

export interface WeeklyCandidate {
  id: string;
  source_id: string;
  title: string;
  title_vi: string | null;
  summary: string | null;
  category: string | null;
  importance: number | null;
  quality: number | null;
  points: number;
  comments: number;
  vote_net: number;
  editionDays: number;
  bestPosition: number | null;
}

interface WeeklyStoryLine {
  item_id: string;
  text: string;
}

interface WeeklyEdition {
  week: string;
  issue: number;
  start_date: string;
  end_date: string;
  item_ids: string[];
  intro_en: string | null;
  intro_vi: string | null;
  stories_en: WeeklyStoryLine[];
  stories_vi: WeeklyStoryLine[];
  fallback: boolean;
}

export function weeklyScore(c: WeeklyCandidate): number {
  const base = rankScoreWithoutBreaking({
    importance: c.importance ?? 0,
    quality: c.quality ?? 0,
    points: c.points,
    comments: c.comments,
    publishedAt: 0,
    now: 0,
    voteNet: c.vote_net,
    category: storyCategory(c.category),
  });
  const days = Math.min(c.editionDays, EDITION_DAY_CAP);
  const top = c.bestPosition !== null && c.bestPosition < 3;
  return (
    base * (1 + EDITION_DAY_BOOST * days) * (top ? 1 + EDITION_TOP_BOOST : 1)
  );
}

export function rankWeeklyCandidates(
  candidates: readonly WeeklyCandidate[],
  limit = WEEKLY_MAX_STORIES
): WeeklyCandidate[] {
  const scored = candidates
    .map((c) => ({ c, score: weeklyScore(c) }))
    .sort((a, b) => b.score - a.score || a.c.id.localeCompare(b.c.id))
    .map(({ c }) => c);
  return pickDiverse(scored, { limit });
}

export function editionHits(
  snapshots: readonly { date: string; bullets_en: string | null }[],
  canonical: ReadonlyMap<string, string> = new Map()
): Map<string, { days: number; best: number }> {
  const hits = new Map<string, { days: Set<string>; best: number }>();
  for (const snap of snapshots) {
    topBullets(snap.bullets_en, 64).forEach((bullet, position) => {
      const ids = bullet.item_ids ?? (bullet.item_id ? [bullet.item_id] : []);
      for (const raw of ids) {
        const id = canonical.get(raw) ?? raw;
        const hit = hits.get(id) ?? { days: new Set<string>(), best: position };
        hit.days.add(snap.date);
        hit.best = Math.min(hit.best, position);
        hits.set(id, hit);
      }
    });
  }
  return new Map(
    [...hits].map(([id, h]) => [id, { days: h.days.size, best: h.best }])
  );
}

export function weeklyGateReason(opts: {
  issue: number | null;
  existing: {
    fallback: number;
    intro_vi: string | null;
    stories_vi: string | null;
    updated_at: number;
  } | null;
  nowMs: number;
}): string | null {
  if (opts.issue === null) return "before the first weekly issue";
  const row = opts.existing;
  if (!row) return null;
  const complete =
    row.fallback === 0 &&
    Boolean(row.intro_vi) &&
    (row.stories_vi ?? "[]") !== "[]";
  if (complete) return "edition already written";
  if (opts.nowMs - row.updated_at < WEEKLY_RETRY_MS) {
    return "incomplete edition retried recently";
  }
  return null;
}

function oneLine(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const flat = value.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

interface WeeklyLlmOutput {
  intro_en: string | null;
  intro_vi: string | null;
  en: Map<string, string>;
  vi: Map<string, string>;
}

export function sanitizeWeeklyOutput(
  parsed: unknown,
  ids: ReadonlySet<string>
): WeeklyLlmOutput {
  const out: WeeklyLlmOutput = {
    intro_en: null,
    intro_vi: null,
    en: new Map(),
    vi: new Map(),
  };
  if (!parsed || typeof parsed !== "object") return out;
  const p = parsed as Record<string, unknown>;
  out.intro_en = oneLine(p.intro_en, INTRO_MAX);
  const introVi = oneLine(p.intro_vi, INTRO_MAX);
  out.intro_vi = introVi && looksVietnamese(introVi) ? introVi : null;
  if (Array.isArray(p.stories)) {
    for (const entry of p.stories) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      const id = typeof e.id === "string" ? e.id : null;
      if (!id || !ids.has(id)) continue;
      const en = oneLine(e.en, LINE_MAX);
      const vi = oneLine(e.vi, LINE_MAX);
      if (en) out.en.set(id, en);
      if (vi && looksVietnamese(vi)) out.vi.set(id, vi);
    }
  }
  return out;
}

export function composeWeeklyEdition(
  week: string,
  rows: readonly WeeklyCandidate[],
  llm: WeeklyLlmOutput | null
): WeeklyEdition | null {
  const bounds = weekBounds(week);
  const issue = weekIssue(week);
  if (!bounds || issue === null) return null;
  const lines = composeWeeklyLines(rows, llm);
  if (!lines) return null;
  return {
    week,
    issue,
    start_date: bounds.start,
    end_date: bounds.end,
    ...lines,
  };
}

export interface WeeklyLines {
  item_ids: string[];
  intro_en: string | null;
  intro_vi: string | null;
  stories_en: WeeklyStoryLine[];
  stories_vi: WeeklyStoryLine[];
  fallback: boolean;
}

export function composeWeeklyLines(
  rows: readonly WeeklyCandidate[],
  llm: WeeklyLlmOutput | null
): WeeklyLines | null {
  if (rows.length === 0) return null;
  const stories_en: WeeklyStoryLine[] = [];
  const stories_vi: WeeklyStoryLine[] = [];
  for (const row of rows) {
    const en =
      llm?.en.get(row.id) ?? oneLine(stripTitleMarker(row.title), LINE_MAX);
    if (en) stories_en.push({ item_id: row.id, text: en });
    const titleVi = row.title_vi
      ? oneLine(stripTitleMarker(row.title_vi), LINE_MAX)
      : null;
    const vi =
      llm?.vi.get(row.id) ??
      (titleVi && looksVietnamese(titleVi) ? titleVi : null);
    if (vi) stories_vi.push({ item_id: row.id, text: vi });
  }
  if (stories_en.length === 0) return null;
  const llmUseful = Boolean(llm?.intro_en) && (llm?.en.size ?? 0) > 0;
  return {
    item_ids: rows.map((r) => r.id),
    intro_en: llm?.intro_en ?? null,
    intro_vi: llm?.intro_vi ?? null,
    stories_en,
    stories_vi,
    fallback: !llmUseful,
  };
}

function weekSecBounds(start: string, end: string) {
  const from = Math.floor(
    Date.parse(`${start}T00:00:00${AUDIENCE_UTC_OFFSET}`) / 1000
  );
  const to =
    Math.floor(Date.parse(`${end}T00:00:00${AUDIENCE_UTC_OFFSET}`) / 1000) +
    86_400;
  return { from, to };
}

interface CandidateRow {
  id: string;
  source_id: string;
  title: string;
  title_vi: string | null;
  summary: string | null;
  category: string | null;
  llm_importance: number | null;
  llm_quality: number | null;
  points: number | null;
  comments: number | null;
  signal_url: string | null;
  merged_members: string | null;
  vote_net: number | null;
}

export async function loadWeeklyCandidates(
  env: Pick<Env, "DB">,
  week: string
): Promise<WeeklyCandidate[]> {
  const bounds = weekBounds(week);
  if (!bounds) return [];
  return loadRangeCandidates(env, bounds);
}

export async function loadRangeCandidates(
  env: Pick<Env, "DB">,
  bounds: { start: string; end: string }
): Promise<WeeklyCandidate[]> {
  const { results: snaps } = await env.DB.prepare(
    "SELECT date, bullets_en FROM tldr_snapshots WHERE date >= ? AND date <= ? ORDER BY date"
  )
    .bind(bounds.start, bounds.end)
    .all<{ date: string; bullets_en: string | null }>();
  const citedRaw = new Set<string>();
  for (const [id] of editionHits(snaps ?? [])) citedRaw.add(id);

  const canonical = new Map<string, string>();
  if (citedRaw.size > 0) {
    const { results: dups } = await env.DB.prepare(
      `SELECT id, duplicate_of FROM items
       WHERE id IN (SELECT value FROM json_each(?)) AND duplicate_of IS NOT NULL`
    )
      .bind(JSON.stringify([...citedRaw]))
      .all<{ id: string; duplicate_of: string }>();
    for (const d of dups ?? []) canonical.set(d.id, d.duplicate_of);
  }
  const hits = editionHits(snaps ?? [], canonical);

  const select = `SELECT i.id, i.source_id, i.title, tr.title AS title_vi,
      i.summary, i.category, i.llm_importance, i.llm_quality, i.points,
      i.comments, i.url AS signal_url,
      (SELECT json_group_array(json_array(m.source_id, m.points, m.comments, m.url))
         FROM items m WHERE m.duplicate_of = i.id AND m.status = 'merged') AS merged_members,
      COALESCE(vote_sum.vote_net, 0) AS vote_net
    FROM items i
    LEFT JOIN translations tr ON tr.item_id = i.id AND tr.lang = 'vi'
    LEFT JOIN (SELECT item_id, SUM(value) AS vote_net FROM item_votes GROUP BY item_id) AS vote_sum ON vote_sum.item_id = i.id
    WHERE i.status = 'published'`;
  const { from, to } = weekSecBounds(bounds.start, bounds.end);
  const [cited, windowRows] = await Promise.all([
    hits.size > 0
      ? env.DB.prepare(
          `${select} AND i.id IN (SELECT value FROM json_each(?))
           AND i.published_at >= ? AND i.published_at < ?`
        )
          .bind(JSON.stringify([...hits.keys()]), from, to)
          .all<CandidateRow>()
      : Promise.resolve({ results: [] as CandidateRow[] }),
    env.DB.prepare(
      `${select} AND i.published_at >= ? AND i.published_at < ?
       ORDER BY i.llm_importance DESC, i.rank_score DESC
       LIMIT ${WEEKLY_WINDOW_CANDIDATES}`
    )
      .bind(from, to)
      .all<CandidateRow>(),
  ]);
  const byId = new Map<string, WeeklyCandidate>();
  for (const row of [...(cited.results ?? []), ...(windowRows.results ?? [])]) {
    if (byId.has(row.id)) continue;
    const hit = hits.get(row.id);
    const signals = rowRankSignals(row);
    byId.set(row.id, {
      id: row.id,
      source_id: row.source_id,
      title: row.title,
      title_vi: row.title_vi,
      summary: row.summary,
      category: row.category,
      importance: row.llm_importance,
      quality: row.llm_quality,
      points: signals.points,
      comments: signals.comments,
      vote_net: row.vote_net ?? 0,
      editionDays: hit?.days ?? 0,
      bestPosition: hit?.best ?? null,
    });
  }
  return [...byId.values()];
}

export function weeklyPrompt(
  week: string,
  rows: readonly WeeklyCandidate[],
  period = `ISO week ${week}`
) {
  const items = rows.map((r) => ({
    id: r.id,
    title: stripTitleMarker(r.title),
    summary: r.summary
      ? stripSourceBoilerplate(r.summary).slice(0, 400)
      : undefined,
    title_vi: r.title_vi ?? undefined,
  }));
  return `These are the ${rows.length} most important AI/tech stories of ${period}, best first. Write the weekly edition of a news digest, in English and in Vietnamese.

- "intro_en": 2–3 sentences (at most 450 characters) on what defined the week: name the two or three biggest stories and the thread that connects them. Only facts from the items.
- "intro_vi": the same intro the way a Vietnamese tech journalist would write it, following the house style above, never word by word.
- "stories": one entry per item id, in the given order, with "en" (one sentence, 120–200 characters: what happened and why it matters) and "vi" (the same facts in Vietnamese). Keep names, numbers and hedges; add nothing the item does not say.

Items:
${JSON.stringify(items)}

Respond with strict JSON only: {"intro_en":"...","intro_vi":"...","stories":[{"id":"...","en":"...","vi":"..."}]}`;
}

export async function generateWeeklyCopy(
  env: Env,
  week: string,
  rows: readonly WeeklyCandidate[],
  period?: string
): Promise<{
  output: WeeklyLlmOutput | null;
  tokens: number;
  error?: string;
  providerFailure?: boolean;
}> {
  const ids = new Set(rows.map((r) => r.id));
  const deadline = Date.now() + WEEKLY_TIMEOUT_MS;
  let lastError: unknown = null;
  try {
    const system = await viSystemPrompt(
      env,
      VI_STYLE,
      rows.map((r) => `${r.title}\n${r.summary ?? ""}`).join("\n")
    );
    for (let pass = 1; pass <= WEEKLY_PASSES; pass++) {
      const remaining = deadline - Date.now();
      if (pass > 1 && remaining < WEEKLY_PASS_MIN_MS) break;
      try {
        const { content, tokens } = await callAnyrouter(
          env,
          [
            { role: "system", content: system },
            { role: "user", content: weeklyPrompt(week, rows, period) },
          ],
          {
            json: true,
            modelSpec: env.ANYROUTER_TLDR_MODEL,
            task: "tldr",
            sensitive: true,
            timeoutMs: remaining,
            maxSliceMs: TLDR_SLICE_MAX_MS,
            firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
            maxTokens: WEEKLY_MAX_TOKENS,
            accept: (raw) => {
              try {
                const out = sanitizeWeeklyOutput(parseJson(raw), ids);
                return Boolean(out.intro_en) && out.en.size > 0;
              } catch {
                return false;
              }
            },
          }
        );
        return {
          output: sanitizeWeeklyOutput(parseJson(content), ids),
          tokens,
        };
      } catch (error) {
        lastError = error;
        if (!isProviderFailure(error)) break;
      }
    }
  } catch (error) {
    lastError = error;
  }
  const providerFailure = isProviderFailure(lastError);
  (providerFailure ? console.warn : console.error)(
    "weekly edition LLM failed:",
    lastError
  );
  const message =
    lastError instanceof Error ? lastError.message : String(lastError);
  return { output: null, tokens: 0, error: message, providerFailure };
}

interface WeeklyRunStats {
  generated: boolean;
  tokens: number;
  reason: string;
  week: string;
  llmCalled?: boolean;
}

async function buildWeeklyEdition(
  env: Env,
  week: string
): Promise<{
  edition: WeeklyEdition | null;
  tokens: number;
  reason: string;
  llmCalled: boolean;
}> {
  const candidates = await loadWeeklyCandidates(env, week);
  const rows = rankWeeklyCandidates(candidates);
  if (rows.length === 0) {
    return {
      edition: null,
      tokens: 0,
      reason: `no stories in ${week}`,
      llmCalled: false,
    };
  }
  const copy = await generateWeeklyCopy(env, week, rows);
  const edition = composeWeeklyEdition(week, rows, copy.output);
  if (!edition) {
    return {
      edition: null,
      tokens: copy.tokens,
      reason: "nothing to persist",
      llmCalled: true,
    };
  }
  const reason = !edition.fallback
    ? `${edition.stories_en.length} EN / ${edition.stories_vi.length} VI stories`
    : copy.providerFailure
      ? `title fallback, model chain unavailable; retry in ${WEEKLY_RETRY_MS / 3_600_000}h`
      : `LLM failed (${copy.error ?? "no intro"}); title fallback`;
  return { edition, tokens: copy.tokens, reason, llmCalled: true };
}

interface ExistingWeekRow {
  week: string;
  fallback: number;
  intro_vi: string | null;
  stories_vi: string | null;
  updated_at: number;
  created_at: number;
}

function weeksToConsider(nowMs: number): string[] {
  const last = lastClosedWeek(nowMs);
  const weeks: string[] = [];
  for (let back = WEEKLY_BACKFILL_WEEKS - 1; back >= 0; back--) {
    const week = shiftWeek(last, -back);
    if (week && weekIssue(week) !== null) weeks.push(week);
  }
  return weeks;
}

export async function ensureWeeklyEdition(
  env: Env,
  nowMs: number = Date.now()
): Promise<WeeklyRunStats> {
  const weeks = weeksToConsider(nowMs);
  const latest = lastClosedWeek(nowMs);
  if (weeks.length === 0) {
    return {
      generated: false,
      tokens: 0,
      reason: "before the first weekly issue",
      week: latest,
    };
  }
  const { results } = await env.DB.prepare(
    "SELECT week, fallback, intro_vi, stories_vi, updated_at, created_at FROM weekly_snapshots WHERE week >= ?"
  )
    .bind(weeks[0])
    .all<ExistingWeekRow>();
  const rows = new Map((results ?? []).map((row) => [row.week, row]));

  let lastReason = "edition already written";
  let tokens = 0;
  let llmCalled = false;
  for (const week of weeks) {
    const existing = rows.get(week) ?? null;
    const gate = weeklyGateReason({
      issue: weekIssue(week),
      existing,
      nowMs,
    });
    if (gate) {
      lastReason = gate;
      continue;
    }
    const built = await buildWeeklyEdition(env, week);
    tokens += built.tokens;
    if (built.llmCalled) llmCalled = true;
    if (!built.edition) {
      lastReason = built.reason;
      continue;
    }
    if (existing && existing.fallback === 0 && built.edition.fallback) {
      await env.DB.prepare(
        "UPDATE weekly_snapshots SET updated_at = ? WHERE week = ?"
      )
        .bind(nowMs, week)
        .run();
      return {
        generated: false,
        tokens,
        reason: `kept existing edition: ${built.reason}`,
        week,
        llmCalled,
      };
    }
    await writeWeeklyEdition(env, built.edition, existing, nowMs);
    return { generated: true, tokens, reason: built.reason, week, llmCalled };
  }
  return {
    generated: false,
    tokens,
    reason: lastReason,
    week: latest,
    llmCalled,
  };
}

async function writeWeeklyEdition(
  env: Env,
  edition: WeeklyEdition,
  existing: ExistingWeekRow | null,
  nowMs: number
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO weekly_snapshots (week, issue, start_date, end_date, item_ids,
       intro_en, intro_vi, stories_en, stories_vi, fallback, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(week) DO UPDATE SET
       issue = excluded.issue,
       start_date = excluded.start_date,
       end_date = excluded.end_date,
       item_ids = excluded.item_ids,
       intro_en = excluded.intro_en,
       intro_vi = excluded.intro_vi,
       stories_en = excluded.stories_en,
       stories_vi = excluded.stories_vi,
       fallback = excluded.fallback,
       updated_at = excluded.updated_at`
  )
    .bind(
      edition.week,
      edition.issue,
      edition.start_date,
      edition.end_date,
      JSON.stringify(edition.item_ids),
      edition.intro_en,
      edition.intro_vi,
      JSON.stringify(edition.stories_en),
      JSON.stringify(edition.stories_vi),
      edition.fallback ? 1 : 0,
      existing?.created_at ?? nowMs,
      nowMs
    )
    .run();
}

interface WeeklyPreview extends WeeklyRunStats {
  edition: WeeklyEdition | null;
}

export async function previewWeeklyEdition(
  env: Env,
  nowMs: number = Date.now(),
  week: string = lastClosedWeek(nowMs)
): Promise<WeeklyPreview> {
  if (weekIssue(week) === null) {
    return {
      generated: false,
      tokens: 0,
      reason: "before the first weekly issue",
      week,
      edition: null,
    };
  }
  const built = await buildWeeklyEdition(env, week);
  return {
    generated: built.edition !== null,
    tokens: built.tokens,
    reason: `preview: ${built.reason}`,
    week,
    edition: built.edition,
  };
}

export function summarizeWeeklyPreview(edition: WeeklyEdition | null): {
  week: string;
  stories: number;
  intro_en: string | null;
  intro_vi: string | null;
  en: string[];
  vi: string[];
} | null {
  if (!edition) return null;
  const head = (lines: WeeklyStoryLine[]) =>
    lines.slice(0, 3).map((l) => l.text.slice(0, 160));
  return {
    week: edition.week,
    stories: edition.stories_en.length,
    intro_en: edition.intro_en?.slice(0, 240) ?? null,
    intro_vi: edition.intro_vi?.slice(0, 240) ?? null,
    en: head(edition.stories_en),
    vi: head(edition.stories_vi),
  };
}
