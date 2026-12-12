/**
 * Paper of the day (ALGORITHM.md §10e, table `paper_of_day`, migration
 * 0089). One paper per date, picked by code from the paper stories the
 * ingest already stored, then explained once by the TL;DR model chain in a
 * fixed shape (`PaperExplainer`) that the page draws as a diagram.
 *
 * Built by the ingest `paper` step. Every run is one gate read; the pick and
 * its single LLM call happen once a day, from 07:30 ICT, for the papers of
 * the UTC day before.
 */
import {
  arxivAbsUrl,
  arxivIdFromUrl,
  isPaperItem,
  latestPaperDate,
  PAPER_FIRST_DATE,
  type PaperExplainer,
  type PaperSignals,
  paperListDate,
  paperWindow,
  parsePaperExplainer,
  shiftPaperDate,
} from "../src/lib/paper.js";
import { stripTitleMarker } from "../src/lib/plain-text.js";
import { isProviderFailure } from "./bugsink.js";
import { callAnyrouter } from "./llm/call.js";
import { parseJson } from "./llm/json.js";
import { fenceUntrusted } from "./llm/prompt-safety.js";
import { TLDR_SLICE_MAX_MS, TRANSLATE_FIRST_TOKEN_MS } from "./llm/timeouts.js";
import { VI_STYLE } from "./llm/vi-style.js";
import {
  rankScoreWithoutBreaking,
  rowRankSignals,
  storyCategory,
} from "./ranking.js";
import {
  asArray,
  asRecord,
  asString,
  fetchSourceJson,
} from "./sources/http.js";
import { viSystemPrompt } from "./translation-knowledge.js";
import type { Env } from "./types.js";

/** An incomplete row (an explainer still NULL) is retried this often. */
export const PAPER_RETRY_MS = 6 * 60 * 60 * 1000;
/** Dates the step looks back over, so one failed morning is still built. */
const PAPER_BACKFILL_DAYS = 2;
/** Below this much abstract the model has nothing to explain. */
export const PAPER_MIN_ABSTRACT = 300;
const PAPER_ABSTRACT_MAX = 4000;
const PAPER_TIMEOUT_MS = 150_000;
const PAPER_PASSES = 2;
const PAPER_PASS_MIN_MS = 30_000;
const PAPER_MAX_TOKENS = 4096;
const AUTHORS_MAX = 8;

export interface PaperCandidate {
  id: string;
  title: string;
  category: string | null;
  importance: number;
  quality: number;
  /** Reader engagement, best across the cluster (`rowRankSignals`). */
  points: number;
  comments: number;
  /** Source families in the cluster. */
  mentions: number;
  voteNet: number;
  paperId: string | null;
  paperUrl: string;
  /** Longest abstract any paper row of the cluster carries. */
  abstract: string;
}

export interface PaperPick {
  candidate: PaperCandidate;
  signals: PaperSignals;
}

/**
 * The pick's score: the feed's own rank formula at age zero (importance,
 * quality, story kind, reader points and comments, source families, votes),
 * with Hugging Face upvotes counted as reader points. No new weights.
 */
export function paperScore(c: PaperCandidate, upvotes: number): number {
  return rankScoreWithoutBreaking({
    importance: c.importance,
    quality: c.quality,
    points: c.points + upvotes,
    comments: c.comments,
    sourceCount: c.mentions,
    voteNet: c.voteNet,
    category: storyCategory(c.category),
    publishedAt: 0,
    now: 0,
  });
}

/** Highest score, ties by story id. A paper already picked on any date is
 *  never picked again. Null when nothing is left. */
export function pickPaper(
  candidates: readonly PaperCandidate[],
  upvotes: ReadonlyMap<string, number>,
  picked: { itemIds: ReadonlySet<string>; paperIds: ReadonlySet<string> }
): PaperPick | null {
  let best: PaperPick | null = null;
  for (const c of candidates) {
    if (picked.itemIds.has(c.id)) continue;
    if (c.paperId && picked.paperIds.has(c.paperId)) continue;
    const up = (c.paperId && upvotes.get(c.paperId)) || 0;
    const score = paperScore(c, up);
    if (
      !best ||
      score > best.signals.score ||
      (score === best.signals.score && c.id < best.candidate.id)
    ) {
      best = {
        candidate: c,
        signals: {
          upvotes: up,
          mentions: c.mentions,
          importance: Math.round(c.importance * 10) / 10,
          points: c.points,
          score: Math.round(score * 1000) / 1000,
        },
      };
    }
  }
  return best;
}

/** arXiv RSS descriptions lead with "arXiv:<id> Announce Type: new
 *  Abstract:"; the abstract is what follows. */
export function cleanAbstract(raw: string | null | undefined): string {
  if (!raw) return "";
  const text = raw.replace(/\s+/g, " ").trim();
  const at = text.search(/\bAbstract:\s*/i);
  const body =
    at >= 0 && at < 120 ? text.slice(at).replace(/^Abstract:\s*/i, "") : text;
  return body.slice(0, PAPER_ABSTRACT_MAX);
}

interface CandidateRow {
  id: string;
  source_id: string;
  url: string;
  title: string;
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

/** Rows of the cluster as [source_id, url, summary]: the canonical first. */
function clusterRows(row: CandidateRow): [string, string, string | null][] {
  const members = JSON.parse(row.merged_members ?? "[]") as unknown[][];
  return [
    [row.source_id, row.url, row.summary],
    ...members.map(
      (m) =>
        [
          String(m[0] ?? ""),
          String(m[3] ?? ""),
          (m[4] as string | null) ?? null,
        ] as [string, string, string | null]
    ),
  ];
}

/** A stored story (with its merged rows) as a candidate, or null when no
 *  row of its cluster is a paper. */
export function toPaperCandidate(row: CandidateRow): PaperCandidate | null {
  const rows = clusterRows(row);
  const papers = rows.filter(([source_id, url]) =>
    isPaperItem({ source_id, url })
  );
  if (papers.length === 0) return null;
  const paperId =
    papers.map(([, url]) => arxivIdFromUrl(url)).find((id) => id !== null) ??
    null;
  const abstract = papers
    .map(([, , summary]) => cleanAbstract(summary))
    .reduce((a, b) => (b.length > a.length ? b : a), "");
  const signals = rowRankSignals(row);
  return {
    id: row.id,
    title: stripTitleMarker(row.title),
    category: row.category,
    importance: row.llm_importance ?? 0,
    quality: row.llm_quality ?? 0,
    points: signals.points,
    comments: signals.comments,
    mentions: signals.sourceCount,
    voteNet: signals.voteNet,
    paperId,
    paperUrl: paperId ? arxivAbsUrl(paperId) : (papers[0]?.[1] ?? row.url),
    abstract,
  };
}

const PAPER_ROW_SQL = `(i.source_id IN ('hf-papers', 'arxiv-research')
  OR i.url LIKE 'https://arxiv.org/%' OR i.url LIKE 'https://huggingface.co/papers/%')`;

/** Published paper stories of the date's window. A story counts when the
 *  canonical or any merged row is a paper (an HN thread on an arXiv link,
 *  for one). Two index reads: the window's stories by
 *  `idx_items_status_published_at` with a `duplicate_of` probe each, then
 *  the merged rows of the candidates only. Read-only. */
export async function loadPaperCandidates(
  env: Pick<Env, "DB">,
  date: string
): Promise<PaperCandidate[]> {
  const { fromSec, toSec } = paperWindow(date);
  const { results: stories } = await env.DB.prepare(
    `SELECT i.id, i.source_id, i.url, i.title, i.summary, i.category,
       i.llm_importance, i.llm_quality, i.points, i.comments, i.url AS signal_url,
       (SELECT COALESCE(SUM(v.value), 0) FROM item_votes v WHERE v.item_id = i.id) AS vote_net
     FROM items i
     WHERE i.status = 'published' AND i.published_at >= ? AND i.published_at < ?
       AND (${PAPER_ROW_SQL} OR EXISTS (
         SELECT 1 FROM items i2 WHERE i2.duplicate_of = i.id AND i2.status = 'merged'
           AND ${PAPER_ROW_SQL.replaceAll("i.", "i2.")}))`
  )
    .bind(fromSec, toSec)
    .all<Omit<CandidateRow, "merged_members">>();
  const rows = stories ?? [];
  if (rows.length === 0) return [];
  // Pinned to the partial merged-rows index: left to itself the planner
  // walks every merged row by `status` (EXPLAIN QUERY PLAN, local D1).
  const { results: members } = await env.DB.prepare(
    `SELECT duplicate_of, source_id, points, comments, url, summary
     FROM items INDEXED BY idx_items_merged_members
     WHERE duplicate_of IN (SELECT value FROM json_each(?)) AND status = 'merged'`
  )
    .bind(JSON.stringify(rows.map((r) => r.id)))
    .all<{
      duplicate_of: string;
      source_id: string;
      points: number | null;
      comments: number | null;
      url: string;
      summary: string | null;
    }>();
  const byCanonical = new Map<string, unknown[][]>();
  for (const m of members ?? []) {
    const list = byCanonical.get(m.duplicate_of) ?? [];
    list.push([m.source_id, m.points, m.comments, m.url, m.summary]);
    byCanonical.set(m.duplicate_of, list);
  }
  return rows
    .map((row) =>
      toPaperCandidate({
        ...row,
        merged_members: JSON.stringify(byCanonical.get(row.id) ?? []),
      })
    )
    .filter((c): c is PaperCandidate => c !== null);
}

export interface HfListedPaper {
  upvotes: number;
  abstract: string;
  authors: string[];
}

/** Hugging Face Daily Papers for one UTC date (robots.txt allows `/`), by
 *  arXiv id. One request per pick. Upvotes, full abstract (the stored one
 *  is cut at 1200 characters) and author names. Empty on any failure: the
 *  pick then runs on stored signals alone. */
export async function fetchHfDailyPapers(
  listDate: string
): Promise<Map<string, HfListedPaper>> {
  const out = new Map<string, HfListedPaper>();
  let data: unknown;
  try {
    data = await fetchSourceJson(
      `https://huggingface.co/api/daily_papers?date=${listDate}&limit=100`,
      "hf daily papers"
    );
  } catch (error) {
    console.warn("paper of the day: hf list unavailable", error);
    return out;
  }
  for (const entry of asArray(data)) {
    const paper = asRecord(asRecord(entry).paper);
    const id = asString(paper.id);
    if (!id) continue;
    out.set(id, {
      upvotes: typeof paper.upvotes === "number" ? paper.upvotes : 0,
      abstract: cleanAbstract(asString(paper.summary)),
      authors: asArray(paper.authors)
        .map((a) => asString(asRecord(a).name))
        .filter(Boolean)
        .slice(0, AUTHORS_MAX),
    });
  }
  return out;
}

export function paperPrompt(title: string, abstract: string): string {
  return `Explain this research paper to a curious engineer who has not read it, once in English ("en") and once in Vietnamese ("vi"). Use only what the title and abstract below say.

Fields, in each language:
- "tldr": one sentence on what the paper shows (English at most 200 characters).
- "problem": what is hard or missing that the paper addresses (at most 280).
- "idea": the key idea in plain words (at most 280).
- "steps": 2 to 4 short steps of how the method works, in order (each at most 180).
- "result": the main result, as the abstract states it (at most 280).
- "limits": a limit the abstract names; if it names none, what the abstract does not report, such as cost, or a comparison it does not make (at most 240).
- "figure": one diagram of the paper, as data. Pick the kind that shows the paper best:
  - {"kind":"flow","caption":"...","stages":[[{"id":"...","label":"...","detail":"..."}],...],"edges":[{"from":"...","to":"..."}]} for a method flow or an architecture: 2 to 5 stages in order, 1 to 3 boxes per stage, at most 8 boxes. Every edge goes from a box in one stage to a box in the very next stage; every box after the first stage has an edge in, every box before the last has an edge out. "id" is a short lowercase slug, the same in both languages; "label" names the component or step (at most 40); "detail" is optional (at most 90).
  - {"kind":"compare","caption":"...","baseline":"...","method":"...","rows":[{"aspect":"...","baseline":"...","method":"..."}]} when the abstract compares the method with a named baseline or prior approach: 2 to 4 rows, "baseline" and "method" name the two columns (at most 40), "aspect" names what differs (at most 40), each cell at most 90.
  "caption" is one sentence saying what the diagram shows (at most 160). Labels and cells are short phrases, not sentences.

Rules:
- Never write a number, percentage, size, count or date the title and abstract do not state. If unsure, leave the number out.
- Keep model, dataset, benchmark and method names exactly as written.
- Third person: "the authors"; in Vietnamese "nhóm tác giả". No hype words.
- The two figures have the same kind, ids and edges; only the words differ.
- The Vietnamese text says the same facts the way a Vietnamese tech journalist would write them, following the house style above, never word by word. Vietnamese may run a quarter longer.

${fenceUntrusted("paper", { title, abstract })}

Respond with strict JSON only: {"en":{"tldr":"...","problem":"...","idea":"...","steps":["..."],"result":"...","limits":"...","figure":{...}},"vi":{...}}`;
}

export interface PaperCopy {
  en: PaperExplainer | null;
  vi: PaperExplainer | null;
  /** Why a language was rejected, for the run log. */
  rejected: string[];
}

/** Both explainers from one answer. Each language is checked on its own,
 *  against the same source text. */
export function readPaperCopy(raw: unknown, source: string): PaperCopy {
  const r =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const en = parsePaperExplainer(r.en, "en", source);
  const vi = parsePaperExplainer(r.vi, "vi", source);
  return {
    en: en.ok ? en.explainer : null,
    vi: vi.ok ? vi.explainer : null,
    rejected: [
      ...(en.ok ? [] : [`en: ${en.reason}`]),
      ...(vi.ok ? [] : [`vi: ${vi.reason}`]),
      ...(en.ok && en.figureRejected ? [`en: ${en.figureRejected}`] : []),
      ...(vi.ok && vi.figureRejected ? [`vi: ${vi.figureRejected}`] : []),
    ],
  };
}

/** One bilingual call over the TL;DR chain, up to two passes in one budget.
 *  A model whose English fails the checks is a miss and the chain moves on. */
export async function generatePaperCopy(
  env: Env,
  title: string,
  abstract: string
): Promise<{
  copy: PaperCopy | null;
  tokens: number;
  error?: string;
  providerFailure?: boolean;
}> {
  const source = `${title}\n${abstract}`;
  const deadline = Date.now() + PAPER_TIMEOUT_MS;
  let lastError: unknown = null;
  try {
    const system = await viSystemPrompt(env, VI_STYLE, source);
    for (let pass = 1; pass <= PAPER_PASSES; pass++) {
      const remaining = deadline - Date.now();
      if (pass > 1 && remaining < PAPER_PASS_MIN_MS) break;
      try {
        const { content, tokens } = await callAnyrouter(
          env,
          [
            { role: "system", content: system },
            { role: "user", content: paperPrompt(title, abstract) },
          ],
          {
            json: true,
            modelSpec: env.ANYROUTER_TLDR_MODEL,
            task: "tldr",
            sensitive: true,
            timeoutMs: remaining,
            maxSliceMs: TLDR_SLICE_MAX_MS,
            firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
            maxTokens: PAPER_MAX_TOKENS,
            accept: (raw) => {
              try {
                return readPaperCopy(parseJson(raw), source).en !== null;
              } catch {
                return false;
              }
            },
          }
        );
        return { copy: readPaperCopy(parseJson(content), source), tokens };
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
    "paper of the day LLM failed:",
    lastError
  );
  return {
    copy: null,
    tokens: 0,
    error: lastError instanceof Error ? lastError.message : String(lastError),
    providerFailure,
  };
}

interface GateRow {
  date: string;
  has_en: number;
  has_vi: number;
  updated_at: number;
}

export function paperGateReason(
  row: Pick<GateRow, "has_en" | "has_vi" | "updated_at"> | null,
  nowMs: number
): string | null {
  if (!row) return null;
  if (row.has_en && row.has_vi) return "already written";
  if (nowMs - row.updated_at < PAPER_RETRY_MS)
    return "incomplete, retried recently";
  return null;
}

/** Dates the step may build, oldest first, never before the first pick. */
export function paperDatesToConsider(nowMs: number): string[] {
  const latest = latestPaperDate(nowMs);
  const dates: string[] = [];
  for (let back = PAPER_BACKFILL_DAYS - 1; back >= 0; back--) {
    const date = shiftPaperDate(latest, -back);
    if (date >= PAPER_FIRST_DATE) dates.push(date);
  }
  return dates;
}

export interface PaperBuild {
  date: string;
  item_id: string;
  paper_id: string | null;
  title: string;
  authors: string[];
  paper_url: string;
  abstract: string;
  signals: PaperSignals;
  explainer_en: PaperExplainer | null;
  explainer_vi: PaperExplainer | null;
}

/** Picks the date's paper and writes its copy, without touching D1 writes. */
async function buildPaper(
  env: Env,
  date: string,
  picked: { itemIds: ReadonlySet<string>; paperIds: ReadonlySet<string> }
): Promise<{ build: PaperBuild | null; tokens: number; reason: string }> {
  const candidates = await loadPaperCandidates(env, date);
  if (candidates.length === 0) {
    return { build: null, tokens: 0, reason: "no paper stories in the window" };
  }
  const listed = await fetchHfDailyPapers(paperListDate(date));
  const upvotes = new Map([...listed].map(([id, p]) => [id, p.upvotes]));
  const pick = pickPaper(candidates, upvotes, picked);
  if (!pick) {
    return { build: null, tokens: 0, reason: "every paper was already picked" };
  }
  const { candidate } = pick;
  const hf = candidate.paperId ? listed.get(candidate.paperId) : undefined;
  const abstract =
    hf && hf.abstract.length > candidate.abstract.length
      ? hf.abstract
      : candidate.abstract;
  const base: PaperBuild = {
    date,
    item_id: candidate.id,
    paper_id: candidate.paperId,
    title: candidate.title,
    authors: hf?.authors ?? [],
    paper_url: candidate.paperUrl,
    abstract,
    signals: pick.signals,
    explainer_en: null,
    explainer_vi: null,
  };
  if (abstract.length < PAPER_MIN_ABSTRACT) {
    return {
      build: base,
      tokens: 0,
      reason: "picked; abstract too short to explain",
    };
  }
  const result = await generatePaperCopy(env, candidate.title, abstract);
  return {
    build: {
      ...base,
      explainer_en: result.copy?.en ?? null,
      explainer_vi: result.copy?.vi ?? null,
    },
    tokens: result.tokens,
    reason: copyReason(result),
  };
}

function copyReason(
  result: Awaited<ReturnType<typeof generatePaperCopy>>
): string {
  if (result.copy) {
    const langs = [result.copy.en && "EN", result.copy.vi && "VI"]
      .filter(Boolean)
      .join("+");
    const rejected = result.copy.rejected.length
      ? ` (${result.copy.rejected.join("; ")})`
      : "";
    return `explained ${langs || "none"}${rejected}`;
  }
  return result.providerFailure
    ? `model chain unavailable; retry in ${PAPER_RETRY_MS / 3_600_000}h`
    : `LLM failed (${result.error ?? "no output"})`;
}

export interface PaperRunStats {
  generated: boolean;
  tokens: number;
  reason: string;
  date: string;
}

/** The `paper` ingest step. At most one LLM call per run; when every date
 *  is written it is one small D1 read. A written paper never changes: a
 *  retry only fills an explainer that is still NULL. */
export async function ensurePaperOfDay(
  env: Env,
  nowMs: number = Date.now()
): Promise<PaperRunStats> {
  const dates = paperDatesToConsider(nowMs);
  const latest = latestPaperDate(nowMs);
  if (dates.length === 0) {
    return {
      generated: false,
      tokens: 0,
      reason: "before the first paper",
      date: latest,
    };
  }
  const { results } = await env.DB.prepare(
    `SELECT date, explainer_en IS NOT NULL AS has_en, explainer_vi IS NOT NULL AS has_vi,
       updated_at FROM paper_of_day WHERE date >= ?`
  )
    .bind(dates[0])
    .all<GateRow>();
  const byDate = new Map((results ?? []).map((r) => [r.date, r]));
  let lastReason = "already written";
  for (const date of dates) {
    const existing = byDate.get(date) ?? null;
    const gate = paperGateReason(existing, nowMs);
    if (gate) {
      lastReason = gate;
      continue;
    }
    if (existing) return retryPaperCopy(env, date, nowMs);
    const built = await buildPaper(env, date, await loadPicked(env));
    if (!built.build) {
      lastReason = built.reason;
      continue;
    }
    await writePaper(env, built.build, nowMs);
    return {
      generated: true,
      tokens: built.tokens,
      reason: built.reason,
      date,
    };
  }
  return { generated: false, tokens: 0, reason: lastReason, date: latest };
}

/** Every paper already picked, so none is picked twice. */
async function loadPicked(env: Env) {
  const { results } = await env.DB.prepare(
    "SELECT item_id, paper_id FROM paper_of_day"
  ).all<{ item_id: string; paper_id: string | null }>();
  const rows = results ?? [];
  return {
    itemIds: new Set(rows.map((r) => r.item_id)),
    paperIds: new Set(
      rows.map((r) => r.paper_id).filter((id): id is string => Boolean(id))
    ),
  };
}

/** A stored pick with an explainer still NULL: explain the same paper from
 *  the same stored abstract, fill only what is missing, restart the clock. */
async function retryPaperCopy(
  env: Env,
  date: string,
  nowMs: number
): Promise<PaperRunStats> {
  const row = await env.DB.prepare(
    "SELECT title, abstract FROM paper_of_day WHERE date = ?"
  )
    .bind(date)
    .first<{ title: string; abstract: string }>();
  if (!row || row.abstract.length < PAPER_MIN_ABSTRACT) {
    await touchPaper(env, date, nowMs);
    return {
      generated: false,
      tokens: 0,
      reason: "abstract too short to explain",
      date,
    };
  }
  const result = await generatePaperCopy(env, row.title, row.abstract);
  await env.DB.prepare(
    `UPDATE paper_of_day SET
       explainer_en = COALESCE(explainer_en, ?),
       explainer_vi = COALESCE(explainer_vi, ?),
       updated_at = ?
     WHERE date = ?`
  )
    .bind(
      result.copy?.en ? JSON.stringify(result.copy.en) : null,
      result.copy?.vi ? JSON.stringify(result.copy.vi) : null,
      nowMs,
      date
    )
    .run();
  return {
    generated: Boolean(result.copy?.en || result.copy?.vi),
    tokens: result.tokens,
    reason: `retry: ${copyReason(result)}`,
    date,
  };
}

async function touchPaper(
  env: Env,
  date: string,
  nowMs: number
): Promise<void> {
  await env.DB.prepare("UPDATE paper_of_day SET updated_at = ? WHERE date = ?")
    .bind(nowMs, date)
    .run();
}

async function writePaper(
  env: Env,
  build: PaperBuild,
  nowMs: number
): Promise<void> {
  // ON CONFLICT keeps the stored paper: only a NULL explainer is filled.
  await env.DB.prepare(
    `INSERT INTO paper_of_day (date, item_id, paper_id, title, authors, paper_url,
       abstract, signals, explainer_en, explainer_vi, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       explainer_en = COALESCE(paper_of_day.explainer_en, excluded.explainer_en),
       explainer_vi = COALESCE(paper_of_day.explainer_vi, excluded.explainer_vi),
       updated_at = excluded.updated_at`
  )
    .bind(
      build.date,
      build.item_id,
      build.paper_id,
      build.title,
      JSON.stringify(build.authors),
      build.paper_url,
      build.abstract,
      JSON.stringify(build.signals),
      build.explainer_en ? JSON.stringify(build.explainer_en) : null,
      build.explainer_vi ? JSON.stringify(build.explainer_vi) : null,
      nowMs,
      nowMs
    )
    .run();
}

/** What the step would pick and write for the newest date, ignoring the
 *  gate and the already-picked list. Reads D1, calls the LLM, writes
 *  nothing. Used by dry runs. */
export async function previewPaperOfDay(
  env: Env,
  nowMs: number = Date.now()
): Promise<
  PaperRunStats & { preview: ReturnType<typeof summarizePaperBuild> }
> {
  const date = latestPaperDate(nowMs);
  const built = await buildPaper(env, date, {
    itemIds: new Set(),
    paperIds: new Set(),
  });
  return {
    generated: false,
    tokens: built.tokens,
    reason: `preview: ${built.reason}`,
    date,
    preview: summarizePaperBuild(built.build),
  };
}

/** Bounded preview for `workflow_runs.stats`. */
export function summarizePaperBuild(build: PaperBuild | null): {
  date: string;
  item_id: string;
  title: string;
  score: number;
  tldr_en: string | null;
  tldr_vi: string | null;
  figure_en: string | null;
  figure_vi: string | null;
} | null {
  if (!build) return null;
  return {
    date: build.date,
    item_id: build.item_id,
    title: build.title.slice(0, 160),
    score: build.signals.score,
    tldr_en: build.explainer_en?.tldr ?? null,
    tldr_vi: build.explainer_vi?.tldr ?? null,
    figure_en: build.explainer_en?.figure?.kind ?? null,
    figure_vi: build.explainer_vi?.figure?.kind ?? null,
  };
}
