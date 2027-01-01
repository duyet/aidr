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
  repairPaperVietnamese,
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

export const PAPER_RETRY_MS = 60 * 60 * 1000;
/**
 * Check-refusals per UTC day. 2 is the first write plus one repair that
 * sees the reason. On 2027-01-01 one paper was sent again about every hour
 * (6 model calls a run). A provider outage does not count, so it still
 * retries every hour.
 */
export const PAPER_COPY_TRIES_PER_DAY = 2;
const PAPER_BACKFILL_DAYS = 2;
export const PAPER_FALLBACK_DAYS = 4;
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
  points: number;
  comments: number;
  mentions: number;
  voteNet: number;
  paperId: string | null;
  paperUrl: string;
  abstract: string;
}

export interface PaperPick {
  candidate: PaperCandidate;
  signals: PaperSignals;
}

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

export function paperPrompt(
  title: string,
  abstract: string,
  refusal?: string | null
): string {
  const prompt = `Explain this research paper to a curious engineer who has not read it, once in English ("en") and once in Vietnamese ("vi"). Use only what the title and abstract below say.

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
- In Vietnamese, the paper's summary is "tóm tắt", never the English word "abstract", unless that word is inside the title and you quote the title as written. Terms Vietnamese tech writing already uses in English (model, benchmark, dataset, token) stay in English.

${fenceUntrusted("paper", { title, abstract })}

Respond with strict JSON only: {"en":{"tldr":"...","problem":"...","idea":"...","steps":["..."],"result":"...","limits":"...","figure":{...}},"vi":{...}}`;
  const reason = refusal?.replace(/\s+/g, " ").trim().slice(0, 160);
  if (!reason) return prompt;
  return `${prompt}\n\nYour previous answer was refused: ${reason}\nFix only that and answer again.`;
}

export interface PaperCopy {
  en: PaperExplainer | null;
  vi: PaperExplainer | null;
  rejected: string[];
}

function parsePaperCopy(
  raw: unknown,
  source: string,
  title: string
): PaperCopy {
  const r =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const en = parsePaperExplainer(r.en, "en", source, title);
  const vi = parsePaperExplainer(r.vi, "vi", source, title);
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

export function readPaperCopy(
  raw: unknown,
  source: string,
  title = ""
): PaperCopy {
  const first = parsePaperCopy(raw, source, title);
  if (!first.rejected.some((r) => r.startsWith("vi: English word left")))
    return first;
  const second = parsePaperCopy(
    repairPaperVietnamese(raw, title),
    source,
    title
  );
  if (!second.vi) return first;
  const enFrom = second.en ? second : first;
  return {
    en: second.en ?? first.en,
    vi: second.vi,
    rejected: [
      ...enFrom.rejected.filter((r) => r.startsWith("en:")),
      ...second.rejected.filter((r) => r.startsWith("vi:")),
    ],
  };
}

function reasonFromChain(error: string | undefined): string | null {
  if (!error) return null;
  const match = /check refused:\s*([^|]+)/i.exec(error);
  const reason = match?.[1]?.replace(/\s+/g, " ").trim();
  return reason ? reason.slice(0, 160) : null;
}

function refusalReason(copy: PaperCopy | null): string | null {
  const reason = copy?.rejected
    .filter((item) => item.startsWith("en:") || item.startsWith("vi:"))
    .join("; ");
  return reason ? reason.slice(0, 160) : null;
}

/** Every hop answered and our check refused it. A timeout or HTTP status is not. */
export function chainRefusedByCheck(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  const mark = "chain exhausted:";
  const at = text.indexOf(mark);
  if (at < 0) return false;
  const hops = text
    .slice(at + mark.length)
    .split(" | ")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return (
    hops.length > 0 &&
    hops.every((hop) => /check refused:|failed accept check/.test(hop))
  );
}

export function paperTriesToday(
  triesAtMs: number | null | undefined,
  tries: number | null | undefined,
  nowMs: number
): number {
  if (!tries || tries < 0 || !triesAtMs) return 0;
  const day = new Date(triesAtMs).toISOString().slice(0, 10);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  return day === today ? tries : 0;
}

/** A finished pair does not count. A provider outage with no copy does not either. */
export function shouldCountPaperAttempt(result: {
  copy: PaperCopy | null;
  providerFailure?: boolean;
}): boolean {
  if (result.copy?.en && result.copy.vi) return false;
  if (!result.copy && result.providerFailure) return false;
  return true;
}

export async function generatePaperCopy(
  env: Env,
  title: string,
  abstract: string,
  refusal?: string | null
): Promise<{
  copy: PaperCopy | null;
  tokens: number;
  error?: string;
  providerFailure?: boolean;
}> {
  const source = `${title}\n${abstract}`;
  const deadline = Date.now() + PAPER_TIMEOUT_MS;
  let lastError: unknown = null;
  const held: { copy: PaperCopy | null } = { copy: null };
  let feedback = refusal ?? null;
  let tokens = 0;
  const keep = (copy: PaperCopy) => {
    const previous = held.copy;
    if (!previous) {
      held.copy = copy;
      return;
    }
    const en = copy.en ?? previous.en;
    const vi = copy.vi ?? previous.vi;
    const from = (lang: "en" | "vi", kept: PaperExplainer | null) => {
      const sourceCopy = kept && copy[lang] ? copy : previous;
      const rows = sourceCopy.rejected.filter((r) => r.startsWith(`${lang}:`));
      return kept ? rows : rows.slice(0, 1);
    };
    held.copy = { en, vi, rejected: [...from("en", en), ...from("vi", vi)] };
  };
  try {
    const system = await viSystemPrompt(env, VI_STYLE, source);
    for (let pass = 1; pass <= PAPER_PASSES; pass++) {
      const remaining = deadline - Date.now();
      if (pass > 1 && remaining < PAPER_PASS_MIN_MS) break;
      if (held.copy?.en && held.copy.vi) break;
      try {
        const { content, tokens: used } = await callAnyrouter(
          env,
          [
            { role: "system", content: system },
            { role: "user", content: paperPrompt(title, abstract, feedback) },
          ],
          {
            json: true,
            modelSpec: env.ANYROUTER_TLDR_MODEL,
            task: "paper",
            sensitive: true,
            timeoutMs: remaining,
            maxSliceMs: TLDR_SLICE_MAX_MS,
            firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
            maxTokens: PAPER_MAX_TOKENS,
            accept: (raw) => {
              let copy: PaperCopy;
              try {
                copy = readPaperCopy(parseJson(raw), source, title);
              } catch {
                return "not JSON";
              }
              keep(copy);
              if (copy.en && copy.vi) return true;
              const reason = refusalReason(copy) ?? "unusable";
              feedback = reason;
              return reason;
            },
          }
        );
        tokens += used;
        const copy = readPaperCopy(parseJson(content), source, title);
        keep(copy);
        if (copy.en && copy.vi) {
          return { copy, tokens, providerFailure: false };
        }
      } catch (error) {
        lastError = error;
        if (!isProviderFailure(error)) break;
      }
    }
  } catch (error) {
    lastError = error;
  }
  const refused = chainRefusedByCheck(lastError);
  const providerFailure =
    !held.copy && isProviderFailure(lastError) && !refused;
  if (lastError && !held.copy) {
    (providerFailure ? console.warn : console.error)(
      "paper of the day LLM failed:",
      lastError
    );
  }
  const error =
    lastError instanceof Error
      ? lastError.message
      : lastError
        ? String(lastError)
        : undefined;
  return { copy: held.copy, tokens, error, providerFailure };
}

interface GateRow {
  date: string;
  has_en: number;
  has_vi: number;
  updated_at: number;
  copy_tries: number | null;
  tries_at: number | null;
  copy_note: string | null;
}

export function paperGateReason(
  row: Pick<
    GateRow,
    "has_en" | "has_vi" | "updated_at" | "copy_tries" | "tries_at"
  > | null,
  nowMs: number
): string | null {
  if (!row) return null;
  if (row.has_en && row.has_vi) return "already written";
  const tries = paperTriesToday(row.tries_at, row.copy_tries, nowMs);
  if (tries >= PAPER_COPY_TRIES_PER_DAY)
    return "explanation still missing; no more tries today";
  if (nowMs - row.updated_at < PAPER_RETRY_MS)
    return "incomplete, retried recently";
  return null;
}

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

interface PaperAttempt {
  copy: PaperCopy | null;
  providerFailure?: boolean;
  error?: string;
}

async function buildPaper(
  env: Env,
  date: string,
  picked: { itemIds: ReadonlySet<string>; paperIds: ReadonlySet<string> }
): Promise<{
  build: PaperBuild | null;
  tokens: number;
  reason: string;
  attempt: PaperAttempt | null;
}> {
  let found: {
    pick: PaperPick;
    listed: Map<string, HfListedPaper>;
  } | null = null;
  let sawCandidates = false;
  for (let back = 0; back <= PAPER_FALLBACK_DAYS && !found; back++) {
    const windowDate = shiftPaperDate(date, -back);
    const candidates = await loadPaperCandidates(env, windowDate);
    if (candidates.length === 0) continue;
    sawCandidates = true;
    if (!pickPaper(candidates, new Map(), picked)) continue;
    const listed = await fetchHfDailyPapers(paperListDate(windowDate));
    const upvotes = new Map([...listed].map(([id, p]) => [id, p.upvotes]));
    const pick = pickPaper(candidates, upvotes, picked);
    if (pick) found = { pick, listed };
  }
  if (!found) {
    return {
      build: null,
      tokens: 0,
      reason: sawCandidates
        ? "every paper in reach was already picked"
        : "no paper stories in the window or the days before it",
      attempt: null,
    };
  }
  const { pick, listed } = found;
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
      attempt: null,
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
    attempt: result,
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
    `SELECT p.date, p.explainer_en IS NOT NULL AS has_en,
       p.explainer_vi IS NOT NULL AS has_vi, p.updated_at,
       t.tries AS copy_tries, t.updated_at AS tries_at, t.note AS copy_note
     FROM paper_of_day p
     LEFT JOIN paper_copy_tries t ON t.date = p.date
     WHERE p.date >= ?`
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
    if (existing) return retryPaperCopy(env, existing, nowMs);
    const built = await buildPaper(env, date, await loadPicked(env));
    if (!built.build) {
      lastReason = built.reason;
      continue;
    }
    await writePaper(env, built.build, nowMs);
    if (built.attempt) {
      await recordPaperAttempt(env, date, built.attempt, emptyTries(), nowMs);
    }
    return {
      generated: true,
      tokens: built.tokens,
      reason: built.reason,
      date,
    };
  }
  return { generated: false, tokens: 0, reason: lastReason, date: latest };
}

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

function emptyTries(): Pick<GateRow, "copy_tries" | "tries_at" | "copy_note"> {
  return { copy_tries: 0, tries_at: null, copy_note: null };
}

async function recordPaperAttempt(
  env: Env,
  date: string,
  result: PaperAttempt,
  previous: Pick<GateRow, "copy_tries" | "tries_at" | "copy_note">,
  nowMs: number
): Promise<void> {
  if (result.copy?.en && result.copy.vi) {
    await env.DB.prepare("DELETE FROM paper_copy_tries WHERE date = ?")
      .bind(date)
      .run();
    return;
  }
  if (!shouldCountPaperAttempt(result)) return;
  const tries =
    paperTriesToday(previous.tries_at, previous.copy_tries, nowMs) + 1;
  const note =
    refusalReason(result.copy) ??
    reasonFromChain(result.error) ??
    previous.copy_note;
  await env.DB.prepare(
    `INSERT INTO paper_copy_tries (date, tries, note, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       tries = excluded.tries,
       note = excluded.note,
       updated_at = excluded.updated_at`
  )
    .bind(date, tries, note, nowMs)
    .run();
}

async function retryPaperCopy(
  env: Env,
  existing: GateRow,
  nowMs: number
): Promise<PaperRunStats> {
  const date = existing.date;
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
  const result = await generatePaperCopy(
    env,
    row.title,
    row.abstract,
    existing.copy_note
  );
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
  await recordPaperAttempt(env, date, result, existing, nowMs);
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
