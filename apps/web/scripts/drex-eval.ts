#!/usr/bin/env tsx
/**
 * Shadow eval of Nace AI's Drex Max v2 (nace-ai/drex-max-v2) against the
 * stored decisions of the current scorer. Read-only on production D1 (SELECT
 * through wranglerSelect, which refuses anything else and checks the write
 * meta). Drex calls use ANYROUTER_LOCAL_API_KEY from the repo-root .env.local
 * (never printed, never the production key, #656). Nothing is written to a
 * remote.
 *
 * Usage (from apps/web):
 *   pnpm exec tsx scripts/drex-eval.ts fetch --days 7 --out <sample.json> [--random 230] [--pairs 100]
 *   pnpm exec tsx scripts/drex-eval.ts run --sample <sample.json> --cache <calls.jsonl>
 *     [--job score|pair|gold|reader|relevance] [--model nace-ai/drex-max-v2] [--cap 900] [--per-minute 4] [--limit N] [--pairs-per-class N]
 *   pnpm exec tsx scripts/drex-eval.ts report --sample <sample.json> --cache <calls.jsonl>
 *     [--model nace-ai/drex-max-v2] [--handcheck <file>] [--dump-disagreements <file>]
 *
 * Jobs, each the request production would send:
 *   score  one call per story with jevScoreQuestions (relevance gate, category,
 *          importance, quality, kind, modality, audience), the same state the
 *          score step sends. Compared with items.llm_* and item_tags.
 *   pair   one call per story pair, one noul question "same event". Positives are
 *          stories the clusterer merged, negatives the closest-looking pairs
 *          that stayed separate.
 *   gold   the 50 hand-banded stories of fixtures/importance-eval.json, through
 *          the score questions, so a model is judged against a band written
 *          before any model ran, not only against Jev.
 *
 * Answers are cached by a hash of model + request body, so a rerun only calls
 * for what it has not seen. The run stops at --cap new calls and after five
 * failures in a row. POST /api/v1/decisions is capped per account and minute
 * (5 on Go from a donated key, 10 on Go, 60 on Pro and Max, shared by every key
 * of the account, production's included), so calls start --per-minute apart and
 * a failed call waits a full minute before its one retry.
 */
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { requireLlmKey } from "../../../videos/daily-news/scripts/local-llm-key.mjs";
import {
  BUILDER_CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE,
  CORE_CATEGORIES,
} from "../worker/llm/categories";
import {
  callSystemOne,
  jevScoreQuestions,
  noulProb,
  type SystemOneAnswer,
  scoreJudgmentFromJev,
} from "../worker/systemone";
import type { Env } from "../worker/types";
import { wranglerSelect } from "./cf-d1";

export const DREX_MODEL = "nace-ai/drex-max-v2";
/** List price per 1M input tokens (AnyRouter /api/v1/models, 2026-12-14). */
export const LIST_PRICE_PER_M = {
  "nace-ai/drex-max-v2": 0.04,
  "typesafe/jev": 0.042,
  "deepseek/deepseek-v4-flash": { in: 0.042448, out: 0.084896 },
} as const;

const here = path.dirname(fileURLToPath(import.meta.url));
const IMPORTANCE_GOLD = path.join(here, "fixtures/importance-eval.json");
const CLUSTER_GOLD = path.join(
  here,
  "fixtures/quality-bench/cluster-gold.json"
);
const HIDE_BELOW = 0.4;

export interface Story {
  id: string;
  title: string;
  summary: string;
  source_id: string;
}

export interface ScoredItem extends Story {
  stratum: "random" | "rejected" | "borderline";
  status: string;
  llm_relevance: number | null;
  llm_importance: number | null;
  llm_quality: number | null;
  category: string | null;
  tags: string[];
  facets: Record<string, { value: string; p: number }>;
}

export interface Pair {
  id: string;
  origin: "merged" | "hard-negative" | "gold" | "gold-negative";
  label: "same" | "distinct";
  a: Story;
  b: Story;
}

interface Baseline {
  jev: {
    ok: number;
    failed: number;
    avgPromptTokens: number;
    durations: number[];
  };
  chat: {
    ok: number;
    avgPromptTokens: number;
    avgCompletionTokens: number;
    durations: number[];
  };
}

export interface Sample {
  /** HN and Lobsters stories of the last 14 days for #918, with the population counts they were drawn from. */
  reader?: { items: ScoredItem[]; population: { n: number; zero: number } };
  days: number;
  fetchedAt: string;
  scored: ScoredItem[];
  pairs: Pair[];
  baseline: Baseline;
}

interface CallRow {
  key: string;
  job: "score" | "pair" | "gold" | "reader" | "relevance";
  ref: string;
  model: string;
  ok: boolean;
  answers: Record<string, SystemOneAnswer> | null;
  inputTokens: number;
  costUsd: number | null;
  ms: number;
  upstreamModel: string;
}

// ---------------------------------------------------------------- stats

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN;
}

export function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return Number.NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] as number;
}

function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]?.[0] === order[i]?.[0]) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++)
      out[(order[k] as readonly [number, number])[1]] = rank;
    i = j + 1;
  }
  return out;
}

/** Spearman rank correlation, ties averaged. */
export function spearman(a: number[], b: number[]): number {
  if (a.length < 3 || a.length !== b.length) return Number.NaN;
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    const x = (ra[i] as number) - ma;
    const y = (rb[i] as number) - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : Number.NaN;
}

/** P(score of a random positive > score of a random negative), ties half. */
export function auc(scores: number[], positive: boolean[]): number {
  const pos = scores.filter((_, i) => positive[i]);
  const neg = scores.filter((_, i) => !positive[i]);
  if (pos.length === 0 || neg.length === 0) return Number.NaN;
  let wins = 0;
  for (const p of pos)
    for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

export interface Confusion {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

export function confusion(
  scores: number[],
  positive: boolean[],
  threshold: number
): Confusion {
  const c = { tp: 0, fp: 0, fn: 0, tn: 0 };
  scores.forEach((s, i) => {
    const pred = s >= threshold;
    if (pred && positive[i]) c.tp++;
    else if (pred) c.fp++;
    else if (positive[i]) c.fn++;
    else c.tn++;
  });
  return c;
}

/** Youden's J = TPR + TNR - 1, the threshold choice that ignores class balance. */
export function bestThreshold(scores: number[], positive: boolean[]): number {
  let best = 0.5;
  let bestJ = Number.NEGATIVE_INFINITY;
  for (let t = 0.05; t <= 0.951; t += 0.05) {
    const c = confusion(scores, positive, t);
    const j =
      c.tp / Math.max(1, c.tp + c.fn) + c.tn / Math.max(1, c.tn + c.fp) - 1;
    if (j > bestJ) {
      bestJ = j;
      best = Number(t.toFixed(2));
    }
  }
  return best;
}

/** Even and odd halves by the last hex digit of the id: fit on one, report on the other. */
export function splitHalf<T extends { id: string }>(rows: T[]): [T[], T[]] {
  const odd = (id: string) => Number.parseInt(id.slice(-1), 16) % 2 === 1;
  return [rows.filter((r) => !odd(r.id)), rows.filter((r) => odd(r.id))];
}

const TOKEN = /[a-z0-9][a-z0-9.+-]*/g;
const STOP = new Set(
  "the a an of to in on for and or with by at from as is are be new says say over after about into its it this that how why what will via vs".split(
    " "
  )
);

function titleTokens(title: string): Set<string> {
  return new Set(
    (title.toLowerCase().match(TOKEN) ?? []).filter(
      (t) => t.length > 2 && !STOP.has(t)
    )
  );
}

export function jaccard(a: string, b: string): number {
  const x = titleTokens(a);
  const y = titleTokens(b);
  if (x.size === 0 || y.size === 0) return 0;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter++;
  return inter / (x.size + y.size - inter);
}

/**
 * The hardest negatives: pairs from one day's separate stories ordered by title
 * overlap, one pair per story, skipping pairs that are merged together.
 */
export function hardNegatives(
  stories: (Story & { day: string })[],
  isMergedPair: (a: string, b: string) => boolean,
  limit: number
): [Story, Story, number][] {
  const byDay = new Map<string, (Story & { day: string })[]>();
  for (const s of stories) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);
  const scored: [Story, Story, number][] = [];
  for (const day of byDay.values()) {
    for (let i = 0; i < day.length; i++) {
      for (let j = i + 1; j < day.length; j++) {
        const a = day[i] as Story;
        const b = day[j] as Story;
        if (isMergedPair(a.id, b.id)) continue;
        const sim = jaccard(a.title, b.title);
        if (sim > 0) scored.push([a, b, sim]);
      }
    }
  }
  scored.sort((x, y) => y[2] - x[2] || x[0].id.localeCompare(y[0].id));
  const used = new Set<string>();
  const out: [Story, Story, number][] = [];
  for (const row of scored) {
    if (out.length >= limit) break;
    if (used.has(row[0].id) || used.has(row[1].id)) continue;
    used.add(row[0].id);
    used.add(row[1].id);
    out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------- requests

export function scoreQuestions() {
  return jevScoreQuestions(
    CORE_CATEGORIES,
    BUILDER_CATEGORIES,
    CATEGORY_DEFINITIONS,
    CATEGORY_RULE
  );
}

export function scoreState(s: Story) {
  return {
    i: 0,
    title: s.title,
    summary: s.summary ?? "",
    source: s.source_id,
  };
}

/**
 * A second wording of the relevance gate for Drex, written after the first
 * run showed it keeps market and politics stories: the subject must be AI, with
 * both answers described. Tried on the same stories; Jev keeps its own wording.
 */
export const RELEVANCE_VARIANT_QUESTIONS = {
  is_ai_tech: {
    type: "noul" as const,
    instructions:
      "Is artificial intelligence, machine learning or the software and hardware industry around it the main subject of this story?",
    criteria: {
      true: "AI models, agents, AI products, AI companies and labs, AI research, AI chips and data centers, AI regulation, or developer tools",
      false:
        "stock markets, macroeconomics, politics, elections, general business, sports, entertainment, science unrelated to computing, personal essays, or text that is not a news story, even when AI is mentioned in passing",
    },
  },
};

export const PAIR_QUESTIONS = {
  same_event: {
    type: "noul" as const,
    instructions:
      "Do story_a and story_b report the same news event: the same announcement, release, deal, ruling, incident or study? Stories that only share a company or topic are not the same event.",
  },
};

export function pairState(p: Pair) {
  const side = (s: Story) => ({
    title: s.title,
    summary: (s.summary ?? "").slice(0, 400),
    source: s.source_id,
  });
  return { story_a: side(p.a), story_b: side(p.b) };
}

// ---------------------------------------------------------------- helpers

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function required(name: string): string {
  const value = arg(name);
  if (!value) throw new Error(name + " is required");
  return value;
}

const sqlId = (id: string) => "'" + id.replace(/[^0-9a-f]/g, "") + "'";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadSample(): Sample {
  return JSON.parse(readFileSync(required("--sample"), "utf-8")) as Sample;
}

function loadCache(file: string): CallRow[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as CallRow);
}

const requestKey = (model: string, state: unknown, questions: unknown) =>
  createHash("sha1")
    .update(JSON.stringify([model, state, questions]))
    .digest("hex")
    .slice(0, 16);

// ---------------------------------------------------------------- fetch

const ITEM_COLUMNS =
  "id, source_id, title, summary, status, llm_relevance, llm_importance, llm_quality, category, tags";

function fetchSample(): void {
  const days = Number(arg("--days") ?? 7);
  const nRandom = Number(arg("--random") ?? 230);
  const nPairs = Number(arg("--pairs") ?? 100);
  const since = "(strftime('%s','now') - " + days * 86_400 + ")";
  const byId = new Map<string, ScoredItem>();
  const add = (
    rows: Record<string, unknown>[],
    stratum: ScoredItem["stratum"]
  ) => {
    for (const r of rows) {
      const id = String(r.id);
      if (byId.has(id)) continue;
      let tags: string[] = [];
      try {
        tags = JSON.parse(String(r.tags ?? "[]")) as string[];
      } catch {
        tags = [];
      }
      byId.set(id, {
        id,
        stratum,
        source_id: String(r.source_id),
        title: String(r.title),
        summary: String(r.summary ?? ""),
        status: String(r.status),
        llm_relevance: r.llm_relevance as number | null,
        llm_importance: r.llm_importance as number | null,
        llm_quality: r.llm_quality as number | null,
        category: (r.category as string | null) ?? null,
        tags,
        facets: {},
      });
    }
  };
  // Every story the hide rule rejected, a random slice of the published ones,
  // and the published ones nearest the 0.4 line.
  add(
    wranglerSelect(
      "SELECT " +
        ITEM_COLUMNS +
        " FROM items WHERE status = 'rejected' AND llm_relevance IS NOT NULL AND fetched_at > " +
        since +
        " ORDER BY id"
    ),
    "rejected"
  );
  add(
    wranglerSelect(
      "SELECT " +
        ITEM_COLUMNS +
        " FROM items WHERE status = 'published' AND llm_relevance BETWEEN 0.4 AND 0.65 AND fetched_at > " +
        since +
        " ORDER BY id LIMIT 40"
    ),
    "borderline"
  );
  add(
    wranglerSelect(
      "SELECT " +
        ITEM_COLUMNS +
        " FROM items WHERE status = 'published' AND llm_relevance IS NOT NULL AND fetched_at > " +
        since +
        " ORDER BY id LIMIT " +
        nRandom
    ),
    "random"
  );
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids
      .slice(i, i + 100)
      .map(sqlId)
      .join(",");
    for (const r of wranglerSelect(
      "SELECT item_id, facet, value, confidence FROM item_tags WHERE source = 'scorer' AND facet IN ('kind','modality','audience') AND item_id IN (" +
        list +
        ")"
    )) {
      const item = byId.get(String(r.item_id));
      if (item) {
        item.facets[String(r.facet)] = {
          value: String(r.value),
          p: Number(r.confidence),
        };
      }
    }
  }

  // Pairs. Positives: stories the clusterer merged into a published one.
  const merged = wranglerSelect(
    "SELECT m.id AS mid, m.source_id AS msrc, m.title AS mtitle, m.summary AS msum, c.id AS cid, c.source_id AS csrc, c.title AS ctitle, c.summary AS csum FROM items m JOIN items c ON c.id = m.duplicate_of WHERE m.status = 'merged' AND c.status = 'published' AND m.fetched_at > " +
      since +
      " ORDER BY m.id LIMIT " +
      nPairs
  );
  const pairs: Pair[] = merged.map((r) => ({
    id: String(r.mid).slice(0, 10) + ":" + String(r.cid).slice(0, 10),
    origin: "merged" as const,
    label: "same" as const,
    a: {
      id: String(r.mid),
      source_id: String(r.msrc),
      title: String(r.mtitle),
      summary: String(r.msum ?? ""),
    },
    b: {
      id: String(r.cid),
      source_id: String(r.csrc),
      title: String(r.ctitle),
      summary: String(r.csum ?? ""),
    },
  }));
  const mergedPairs = new Set(
    merged.map((r) => [String(r.mid), String(r.cid)].sort().join("|"))
  );
  const pool = wranglerSelect(
    "SELECT id, source_id, title, summary, date(fetched_at, 'unixepoch') AS day FROM items WHERE status = 'published' AND fetched_at > " +
      since +
      " ORDER BY id"
  ).map((r) => ({
    id: String(r.id),
    source_id: String(r.source_id),
    title: String(r.title),
    summary: String(r.summary ?? ""),
    day: String(r.day),
  }));
  for (const [a, b] of hardNegatives(
    pool,
    (x, y) => mergedPairs.has([x, y].sort().join("|")),
    nPairs
  )) {
    pairs.push({
      id: a.id.slice(0, 10) + ":" + b.id.slice(0, 10),
      origin: "hard-negative",
      label: "distinct",
      a,
      b,
    });
  }

  // Production cost, latency and failure of the current scorer, from llm_calls.
  const cutoffMs = since + " * 1000";
  const stat = (model: string) =>
    wranglerSelect(
      "SELECT ok, COUNT(*) AS n, AVG(prompt_tokens) AS pt, AVG(completion_tokens) AS ct FROM llm_calls WHERE task = 'score' AND model = '" +
        model +
        "' AND ts > " +
        cutoffMs +
        " GROUP BY ok"
    );
  const durations = (model: string) =>
    wranglerSelect(
      "SELECT duration_ms AS d FROM llm_calls WHERE task = 'score' AND model = '" +
        model +
        "' AND ok = 1 AND ts > " +
        cutoffMs
    ).map((r) => Number(r.d));
  const pick = (rows: Record<string, unknown>[], ok: number) =>
    rows.find((r) => Number(r.ok) === ok);
  const jevRows = stat("typesafe/jev");
  const chatRows = stat("deepseek/deepseek-v4-flash");
  const sample: Sample = {
    days,
    fetchedAt: new Date().toISOString(),
    scored: [...byId.values()],
    pairs,
    baseline: {
      jev: {
        ok: Number(pick(jevRows, 1)?.n ?? 0),
        failed: Number(pick(jevRows, 0)?.n ?? 0),
        avgPromptTokens: Number(pick(jevRows, 1)?.pt ?? 0),
        durations: durations("typesafe/jev"),
      },
      chat: {
        ok: Number(pick(chatRows, 1)?.n ?? 0),
        avgPromptTokens: Number(pick(chatRows, 1)?.pt ?? 0),
        avgCompletionTokens: Number(pick(chatRows, 1)?.ct ?? 0),
        durations: durations("deepseek/deepseek-v4-flash"),
      },
    },
  };
  writeFileSync(required("--out"), JSON.stringify(sample));
  const strata = (s: string) =>
    sample.scored.filter((i) => i.stratum === s).length;
  console.error(
    "fetch: " +
      sample.scored.length +
      " stories (random " +
      strata("random") +
      ", rejected " +
      strata("rejected") +
      ", borderline " +
      strata("borderline") +
      "), " +
      pairs.length +
      " pairs"
  );
}

/** #918: 50 HN/Lobsters stories Jev scored quality 0 and 50 it did not, last 14 days, plus the counts they come from. */
function fetchReader(): void {
  const file = required("--sample");
  const sample = JSON.parse(readFileSync(file, "utf-8")) as Sample;
  const since = "(strftime('%s','now') - 14 * 86400)";
  const where =
    "status = 'published' AND source_id IN ('hn','lobsters') AND llm_quality IS NOT NULL AND fetched_at > " +
    since;
  const pop = wranglerSelect(
    "SELECT COUNT(*) AS n, SUM(llm_quality = 0) AS zero FROM items WHERE " +
      where
  )[0] as { n: number; zero: number };
  const take = (cond: string) =>
    wranglerSelect(
      "SELECT " +
        ITEM_COLUMNS +
        " FROM items WHERE " +
        where +
        " AND " +
        cond +
        " ORDER BY id LIMIT 50"
    ).map(
      (r): ScoredItem => ({
        id: String(r.id),
        stratum: "random",
        source_id: String(r.source_id),
        title: String(r.title),
        summary: String(r.summary ?? ""),
        status: String(r.status),
        llm_relevance: r.llm_relevance as number | null,
        llm_importance: r.llm_importance as number | null,
        llm_quality: r.llm_quality as number | null,
        category: (r.category as string | null) ?? null,
        tags: [],
        facets: {},
      })
    );
  sample.reader = {
    items: [...take("llm_quality = 0"), ...take("llm_quality > 0")],
    population: { n: Number(pop.n), zero: Number(pop.zero) },
  };
  writeFileSync(file, JSON.stringify(sample));
  console.error(
    "fetch-reader: " +
      sample.reader.items.length +
      " stories of " +
      pop.n +
      " (" +
      pop.zero +
      " at quality 0)"
  );
}

// ---------------------------------------------------------------- run

interface GoldItem {
  id: string;
  source: string;
  title: string;
  summary: string;
  expectedBand: [number, number];
}

function goldStories(): (Story & { band: [number, number] })[] {
  const items = JSON.parse(
    readFileSync(IMPORTANCE_GOLD, "utf-8")
  ) as GoldItem[];
  return items.map((g) => ({
    id: g.id,
    source_id: g.source,
    title: g.title,
    summary: g.summary ?? "",
    band: g.expectedBand,
  }));
}

/** Cluster gold: the three merged groups as positives, the closest unmerged pairs as negatives. */
export function clusterGoldPairs(): Pair[] {
  const gold = JSON.parse(readFileSync(CLUSTER_GOLD, "utf-8")) as {
    items: { id: string; title: string; source: string }[];
    groups: string[][];
  };
  const byId = new Map(gold.items.map((i) => [i.id, i]));
  const story = (id: string): Story => {
    const i = byId.get(id) as { id: string; title: string; source: string };
    return { id, title: i.title, summary: "", source_id: i.source };
  };
  const same = new Set<string>();
  const pairs: Pair[] = [];
  for (const group of gold.groups) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        same.add([group[i], group[j]].sort().join("|"));
        pairs.push({
          id: "gold:" + group[i] + ":" + group[j],
          origin: "gold",
          label: "same",
          a: story(group[i] as string),
          b: story(group[j] as string),
        });
      }
    }
  }
  const negatives = hardNegatives(
    gold.items.map((i) => ({ ...story(i.id), day: "gold" })),
    (x, y) => same.has([x, y].sort().join("|")),
    40
  );
  for (const [a, b] of negatives) {
    pairs.push({
      id: "gold:" + a.id + ":" + b.id,
      origin: "gold-negative",
      label: "distinct",
      a,
      b,
    });
  }
  return pairs;
}

/** First N merged and first N hard-negative pairs of the sample, then every cluster-gold pair. */
export function evalPairs(sample: Sample, perClass: number): Pair[] {
  const first = (origin: Pair["origin"]) =>
    sample.pairs.filter((p) => p.origin === origin).slice(0, perClass);
  return [...first("merged"), ...first("hard-negative"), ...clusterGoldPairs()];
}

async function run(): Promise<void> {
  const sample = loadSample();
  const cacheFile = required("--cache");
  const job = (arg("--job") ?? "score") as CallRow["job"];
  const model = arg("--model") ?? DREX_MODEL;
  const cap = Number(arg("--cap") ?? 900);
  const perMinute = Number(arg("--per-minute") ?? 4);
  const perClass = Number(arg("--pairs-per-class") ?? Number.POSITIVE_INFINITY);
  const limit = Number(arg("--limit") ?? Number.POSITIVE_INFINITY);
  const env = { ANYROUTER_API_KEY: requireLlmKey() } as Env;
  const questions =
    job === "pair"
      ? PAIR_QUESTIONS
      : job === "relevance"
        ? RELEVANCE_VARIANT_QUESTIONS
        : scoreQuestions();
  const requests: { ref: string; state: unknown }[] =
    job === "score"
      ? sample.scored.map((s) => ({ ref: s.id, state: scoreState(s) }))
      : job === "relevance"
        ? sample.scored
            .slice(0, Number(arg("--relevance-n") ?? 130))
            .map((s) => ({ ref: s.id, state: scoreState(s) }))
        : job === "reader"
          ? (sample.reader?.items ?? []).map((s) => ({
              ref: s.id,
              state: scoreState(s),
            }))
          : job === "gold"
            ? goldStories().map((s) => ({ ref: s.id, state: scoreState(s) }))
            : evalPairs(sample, perClass).map((p) => ({
                ref: p.id,
                state: pairState(p),
              }));
  const seen = new Set(
    loadCache(cacheFile)
      .filter((r) => r.ok)
      .map((r) => r.key)
  );
  const todo = requests
    .filter((r) => !seen.has(requestKey(model, r.state, questions)))
    .slice(0, limit);
  console.error(
    "run: " +
      todo.length +
      " to call (" +
      (requests.length - todo.length) +
      " cached), job " +
      job +
      ", model " +
      model
  );
  const interval = 60_000 / perMinute;
  let lastStart = 0;
  let calls = 0;
  let failures = 0;
  let consecutive = 0;
  const attempt = async (state: object) => {
    const wait = lastStart + interval - Date.now();
    if (wait > 0) await sleep(wait);
    lastStart = Date.now();
    calls++;
    const began = Date.now();
    const res = await callSystemOne(
      env,
      state,
      questions,
      "score",
      model,
      60_000
    );
    return { res, ms: Date.now() - began };
  };
  for (let n = 0; n < todo.length && calls < cap && consecutive < 5; n++) {
    const req = todo[n] as (typeof todo)[number];
    let { res, ms } = await attempt(req.state as object);
    if (!res) {
      await sleep(60_000);
      ({ res, ms } = await attempt(req.state as object));
    }
    const row: CallRow = {
      key: requestKey(model, req.state, questions),
      job,
      ref: req.ref,
      model,
      ok: res !== null,
      answers: res?.answers ?? null,
      inputTokens: res?.inputTokens ?? 0,
      costUsd: res?.costUsd ?? null,
      ms,
      upstreamModel: res?.upstreamModel ?? "",
    };
    appendFileSync(cacheFile, JSON.stringify(row) + "\n");
    if (res) consecutive = 0;
    else {
      failures++;
      consecutive++;
    }
    if ((n + 1) % 25 === 0)
      console.error(
        "run: " + (n + 1) + "/" + todo.length + ", " + failures + " failed"
      );
  }
  console.error(
    "run: done, " +
      calls +
      " calls, " +
      failures +
      " failed" +
      (consecutive >= 5 ? " (stopped: 5 failures in a row)" : "")
  );
}

// ---------------------------------------------------------------- report

interface Verdict {
  job: string;
  id: string;
  winner: "drex" | "stored" | "both" | "neither";
  note: string;
}

const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "-");
const pct = (x: number) =>
  Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "-";

function decode(answers: Record<string, SystemOneAnswer> | null) {
  return answers
    ? scoreJudgmentFromJev(answers, CORE_CATEGORIES, BUILDER_CATEGORIES)
    : null;
}

/** Stored rows written by the chat rubric keep every facet at exactly 0.6. */
function storedBy(item: ScoredItem): "chat" | "jev" {
  const ps = Object.values(item.facets).map((x) => x.p);
  return ps.length > 0 && ps.every((p) => p === 0.6) ? "chat" : "jev";
}

function report(): void {
  const sample = loadSample();
  const model = arg("--model") ?? DREX_MODEL;
  const rows = loadCache(required("--cache")).filter((r) => r.model === model);
  const byRef = (job: string) =>
    new Map(rows.filter((r) => r.job === job && r.ok).map((r) => [r.ref, r]));
  const score = byRef("score");
  const out: string[] = [];
  const say = (line = "") => out.push(line);
  const dump: unknown[] = [];

  const calls = rows.filter((r) => r.ok);
  const okKeys = new Set(calls.map((r) => r.key));
  const failedCalls = new Set(
    rows.filter((r) => !r.ok && !okKeys.has(r.key)).map((r) => r.key)
  ).size;
  say(
    "model " +
      model +
      ": " +
      calls.length +
      " ok calls, " +
      failedCalls +
      " failed rows"
  );
  const served = new Set(calls.map((r) => r.upstreamModel));
  say("served model(s): " + [...served].join(", "));

  // -------- latency and cost
  const lat = (job: string) =>
    rows.filter((r) => r.job === job && r.ok && r.ms >= 0).map((r) => r.ms);
  const drexScoreMs = lat("score");
  const costs = calls.filter((r) => r.job === "score");
  const tok = mean(costs.map((r) => r.inputTokens));
  const cost = mean(costs.map((r) => r.costUsd ?? Number.NaN));
  say("\n## Cost and latency (score job)");
  say(
    "drex: n " +
      drexScoreMs.length +
      ", p50 " +
      f(percentile(drexScoreMs, 0.5) / 1000, 1) +
      "s, p95 " +
      f(percentile(drexScoreMs, 0.95) / 1000, 1) +
      "s (local machine, one call per story)"
  );
  say(
    "drex: avg input tokens " +
      f(tok, 0) +
      ", measured usage.cost " +
      f(cost * 1000, 4) +
      " USD per 1k stories"
  );
  const b = sample.baseline;
  say(
    "jev (prod llm_calls, " +
      sample.days +
      "d): ok " +
      b.jev.ok +
      ", failed " +
      b.jev.failed +
      " (" +
      pct(b.jev.failed / Math.max(1, b.jev.ok + b.jev.failed)) +
      "), p50 " +
      f(percentile(b.jev.durations, 0.5) / 1000, 1) +
      "s, p95 " +
      f(percentile(b.jev.durations, 0.95) / 1000, 1) +
      "s, avg prompt tokens " +
      f(b.jev.avgPromptTokens, 0)
  );
  say(
    "jev list cost: " +
      f((b.jev.avgPromptTokens * LIST_PRICE_PER_M["typesafe/jev"]) / 1000, 4) +
      " USD per 1k stories (tokens x $0.042/M list; prod cost_usd is null, TypeSafe bills the BYOK key)"
  );
  const chatPer1k =
    (1000 / 5) *
    ((b.chat.avgPromptTokens *
      LIST_PRICE_PER_M["deepseek/deepseek-v4-flash"].in +
      b.chat.avgCompletionTokens *
        LIST_PRICE_PER_M["deepseek/deepseek-v4-flash"].out) /
      1e6);
  say(
    "chat fallback (deepseek-v4-flash, batch of 5): ok " +
      b.chat.ok +
      ", p50 " +
      f(percentile(b.chat.durations, 0.5) / 1000, 1) +
      "s per batch, " +
      f(chatPer1k, 4) +
      " USD per 1k stories at list"
  );

  // -------- job 1: relevance gate
  const joined = sample.scored
    .map((s) => ({
      s,
      call: score.get(s.id),
      j: decode(score.get(s.id)?.answers ?? null),
    }))
    .filter((x) => x.call);
  const rel = joined
    .map((x) => ({
      id: x.s.id,
      s: x.s,
      p: noulProb(x.call?.answers ?? {}, "is_ai_tech"),
    }))
    .filter((x): x is { id: string; s: ScoredItem; p: number } => x.p !== null);
  const storedPublish = (s: ScoredItem) => (s.llm_relevance ?? 0) >= HIDE_BELOW;
  type Rel = { id: string; s: ScoredItem; p: number };
  const relevanceSection = (heading: string, rel: Rel[], dumpJob: string) => {
    say("\n## " + heading);
    say(
      "n " +
        rel.length +
        " scored of " +
        sample.scored.length +
        " sampled (coverage " +
        pct(rel.length / sample.scored.length) +
        ")"
    );
    const confAt = (set: typeof rel, t: number) =>
      confusion(
        set.map((x) => x.p),
        set.map((x) => storedPublish(x.s)),
        t
      );
    const showConf = (label: string, c: Confusion) =>
      say(
        label +
          ": drex publish/stored publish " +
          c.tp +
          ", drex publish/stored reject " +
          c.fp +
          ", drex hide/stored publish " +
          c.fn +
          ", drex hide/stored reject " +
          c.tn
      );
    showConf("at 0.40 (production line), all strata", confAt(rel, HIDE_BELOW));
    const rejected = rel.filter((x) => x.s.stratum === "rejected");
    const random = rel.filter((x) => x.s.stratum === "random");
    say(
      "stored rejects Drex also hides at 0.40: " +
        rejected.filter((x) => x.p < HIDE_BELOW).length +
        " of " +
        rejected.length
    );
    say(
      "random published Drex would hide at 0.40: " +
        random.filter((x) => x.p < HIDE_BELOW).length +
        " of " +
        random.length
    );
    say(
      "AUC (stored publish vs Drex p): " +
        f(
          auc(
            rel.map((x) => x.p),
            rel.map((x) => storedPublish(x.s))
          ),
          3
        )
    );
    const [fit, held] = splitHalf(rel);
    const t = bestThreshold(
      fit.map((x) => x.p),
      fit.map((x) => storedPublish(x.s))
    );
    say(
      "threshold fit on the even half: " + t + " (Youden). Held-out odd half:"
    );
    showConf("  held-out at " + t, confAt(held, t));
    showConf("  held-out at 0.40", confAt(held, HIDE_BELOW));
    const byStored = (who: "chat" | "jev") =>
      rel.filter((x) => storedBy(x.s) === who);
    say(
      "stored by chat (all facets at 0.6): " +
        byStored("chat").length +
        ", by jev/unknown: " +
        byStored("jev").length
    );
    for (const x of rel) {
      const stored = storedPublish(x.s);
      const drex = x.p >= HIDE_BELOW;
      if (stored !== drex)
        dump.push({
          job: dumpJob,
          id: x.id,
          stored: x.s.llm_relevance,
          drex: Number(x.p.toFixed(2)),
          title: x.s.title,
          summary: x.s.summary.slice(0, 200),
          source: x.s.source_id,
        });
    }
  };
  relevanceSection(
    "1. Relevance gate (is_ai_tech vs stored hide rule, relevance < 0.4), production wording",
    rel,
    "relevance"
  );
  const variantCalls = byRef("relevance");
  if (variantCalls.size > 0) {
    const variantRel = sample.scored
      .map((s) => ({
        id: s.id,
        s,
        p: noulProb(variantCalls.get(s.id)?.answers ?? {}, "is_ai_tech"),
      }))
      .filter((x): x is Rel => x.p !== null);
    relevanceSection(
      "1b. Relevance gate, Drex-specific wording with true/false criteria (same stories as the first " +
        variantRel.length +
        " above)",
      variantRel,
      "relevance-variant"
    );
  }

  // -------- job 2: facets
  say(
    "\n## 2. Category and facets (decoded like production; stored = items.category, item_tags scorer rows)"
  );
  const cat = joined.filter((x) => x.j && x.s.category);
  const catAgree = cat.filter((x) => x.j?.category === x.s.category);
  say(
    "category: n " +
      cat.length +
      ", exact agreement " +
      pct(catAgree.length / cat.length) +
      " (decode coverage " +
      pct(joined.filter((x) => x.j).length / joined.length) +
      ")"
  );
  for (const who of ["jev", "chat"] as const) {
    const sub = cat.filter((x) => storedBy(x.s) === who);
    say(
      "  stored by " +
        who +
        ": n " +
        sub.length +
        ", agreement " +
        pct(
          sub.filter((x) => x.j?.category === x.s.category).length / sub.length
        )
    );
  }
  for (const x of cat) {
    if (x.j?.category !== x.s.category)
      dump.push({
        job: "category",
        id: x.s.id,
        stored: x.s.category,
        drex: x.j?.category,
        title: x.s.title,
        summary: x.s.summary.slice(0, 200),
        source: x.s.source_id,
      });
  }
  for (const facet of ["kind", "modality", "audience"] as const) {
    const both = joined.filter(
      (x) => x.s.facets[facet] && x.j?.facets?.[facet]
    );
    const agree = both.filter(
      (x) => x.s.facets[facet]?.value === x.j?.facets?.[facet]?.value
    );
    const storedOnly = joined.filter(
      (x) => x.s.facets[facet] && !x.j?.facets?.[facet]
    ).length;
    const drexOnly = joined.filter(
      (x) => !x.s.facets[facet] && x.j?.facets?.[facet]
    ).length;
    say(
      facet +
        ": both present " +
        both.length +
        ", agreement " +
        pct(agree.length / both.length) +
        "; stored only " +
        storedOnly +
        ", drex only " +
        drexOnly +
        " (a facet is kept at p >= 0.5)"
    );
    for (const x of both) {
      if (x.s.facets[facet]?.value !== x.j?.facets?.[facet]?.value)
        dump.push({
          job: facet,
          id: x.s.id,
          stored: x.s.facets[facet],
          drex: x.j?.facets?.[facet],
          title: x.s.title,
          summary: x.s.summary.slice(0, 200),
          source: x.s.source_id,
        });
    }
  }

  // -------- job 3: importance and quality
  say(
    "\n## 3. Importance (1-10) and quality (0-9) vs stored llm_importance, llm_quality"
  );
  for (const [name, getStored, getDrex] of [
    [
      "importance",
      (s: ScoredItem) => s.llm_importance,
      (j: NonNullable<ReturnType<typeof decode>>) => j.importance,
    ],
    [
      "quality",
      (s: ScoredItem) => s.llm_quality,
      (j: NonNullable<ReturnType<typeof decode>>) => j.quality,
    ],
  ] as const) {
    const pairsXY = joined
      .filter((x) => x.j && getStored(x.s) !== null)
      .map(
        (x) =>
          [
            getStored(x.s) as number,
            getDrex(x.j as NonNullable<ReturnType<typeof decode>>),
            x,
          ] as const
      );
    const a = pairsXY.map((p) => p[0]);
    const d = pairsXY.map((p) => p[1]);
    say(
      name +
        ": n " +
        pairsXY.length +
        ", Spearman " +
        f(spearman(a, d), 3) +
        ", mean stored " +
        f(mean(a)) +
        ", mean drex " +
        f(mean(d)) +
        ", mean |diff| " +
        f(mean(pairsXY.map((p) => Math.abs(p[0] - p[1])))) +
        ", within 1 point " +
        pct(
          pairsXY.filter((p) => Math.abs(p[0] - p[1]) <= 1).length /
            pairsXY.length
        )
    );
    for (const who of ["jev", "chat"] as const) {
      const sub = pairsXY.filter((p) => storedBy(p[2].s) === who);
      say(
        "  stored by " +
          who +
          ": n " +
          sub.length +
          ", Spearman " +
          f(
            spearman(
              sub.map((p) => p[0]),
              sub.map((p) => p[1])
            ),
            3
          )
      );
    }
    for (const p of pairsXY) {
      if (Math.abs(p[0] - p[1]) >= 3)
        dump.push({
          job: name,
          id: p[2].s.id,
          stored: p[0],
          drex: Number(p[1].toFixed(2)),
          title: p[2].s.title,
          summary: p[2].s.summary.slice(0, 200),
          source: p[2].s.source_id,
        });
    }
  }
  const gold = byRef("gold");
  const goldItems = JSON.parse(
    readFileSync(IMPORTANCE_GOLD, "utf-8")
  ) as (GoldItem & {
    publishedImportance: number;
  })[];
  const goldRows = goldItems.filter((g) => gold.has(g.id));
  const inBand = (v: number | null | undefined, band: [number, number]) =>
    v !== null && v !== undefined && v >= band[0] - 0.5 && v <= band[1] + 0.5;
  if (goldRows.length > 0) {
    const drexHit = goldRows.filter((g) =>
      inBand(
        decode(gold.get(g.id)?.answers ?? null)?.importance,
        g.expectedBand
      )
    );
    const jevHit = goldRows.filter((g) =>
      inBand(g.publishedImportance, g.expectedBand)
    );
    say(
      "gold bands (fixtures/importance-eval.json, bands written before any model ran; in band = within the band +/- 0.5): " +
        model +
        " " +
        drexHit.length +
        " of " +
        goldRows.length +
        ", jev as published in September " +
        jevHit.length +
        " of " +
        goldRows.length
    );
  }
  const reader = sample.reader;
  const readerCalls = byRef("reader");
  if (reader && readerCalls.size > 0) {
    say("\n## #918 quality 0 on HN and Lobsters (last 14 days)");
    const q = (id: string) =>
      decode(readerCalls.get(id)?.answers ?? null)?.quality;
    const group = (zero: boolean) =>
      reader.items.filter(
        (s) =>
          readerCalls.has(s.id) &&
          ((s.llm_quality ?? 0) === 0) === zero &&
          q(s.id) !== undefined
      );
    const rate = (xs: ScoredItem[], pred: (v: number) => boolean) =>
      xs.length
        ? xs.filter((s) => pred(q(s.id) as number)).length / xs.length
        : Number.NaN;
    const z = group(true);
    const nz = group(false);
    say(
      "population: " +
        reader.population.zero +
        " of " +
        reader.population.n +
        " published HN/Lobsters stories have stored quality 0 (" +
        pct(reader.population.zero / reader.population.n) +
        ")"
    );
    say(
      "stored-0 sample n " +
        z.length +
        ": drex quality 0 for " +
        pct(rate(z, (v) => v === 0)) +
        ", >= 4 for " +
        pct(rate(z, (v) => v >= 4)) +
        ", mean " +
        f(mean(z.map((s) => q(s.id) as number)))
    );
    say(
      "stored>0 sample n " +
        nz.length +
        ": drex quality 0 for " +
        pct(rate(nz, (v) => v === 0)) +
        ", >= 4 for " +
        pct(rate(nz, (v) => v >= 4)) +
        ", mean " +
        f(mean(nz.map((s) => q(s.id) as number))) +
        " (stored mean " +
        f(mean(nz.map((s) => s.llm_quality as number))) +
        ")"
    );
    const w0 = reader.population.zero / reader.population.n;
    say(
      "population-weighted drex quality-0 rate: " +
        pct(
          w0 * rate(z, (v) => v === 0) + (1 - w0) * rate(nz, (v) => v === 0)
        ) +
        " (stored " +
        pct(w0) +
        ")"
    );
    const imp = (id: string) =>
      decode(readerCalls.get(id)?.answers ?? null)?.importance;
    const both = [...z, ...nz].filter(
      (s) => imp(s.id) !== undefined && s.llm_importance !== null
    );
    say(
      "importance vs stored on the same stories: n " +
        both.length +
        ", Spearman " +
        f(
          spearman(
            both.map((s) => s.llm_importance as number),
            both.map((s) => imp(s.id) as number)
          ),
          3
        ) +
        ", mean stored " +
        f(mean(both.map((s) => s.llm_importance as number))) +
        ", mean drex " +
        f(mean(both.map((s) => imp(s.id) as number)))
    );
    for (const s of [...z, ...nz]) {
      if ((s.llm_quality === 0) !== (q(s.id) === 0))
        dump.push({
          job: "reader-quality",
          id: s.id,
          stored: s.llm_quality,
          drex: q(s.id),
          title: s.title,
          summary: s.summary.slice(0, 200),
          source: s.source_id,
        });
    }
  }

  // -------- job 4: same event
  const pairCalls = byRef("pair");
  const pairs = [...sample.pairs, ...clusterGoldPairs()].filter((p) =>
    pairCalls.has(p.id)
  );
  say("\n## 4. Same event (pairwise noul; stored = merged vs kept separate)");
  const pp = pairs
    .map((p) => ({
      id: p.id,
      p,
      same: p.label === "same",
      s:
        noulProb(pairCalls.get(p.id)?.answers ?? {}, "same_event") ??
        Number.NaN,
    }))
    .filter((x) => Number.isFinite(x.s));
  for (const origin of [
    ["merged", "hard-negative"],
    ["gold", "gold-negative"],
  ] as const) {
    const sub = pp.filter((x) => origin.includes(x.p.origin as never));
    if (sub.length === 0) continue;
    const c = confusion(
      sub.map((x) => x.s),
      sub.map((x) => x.same),
      0.5
    );
    say(
      (origin[0] === "merged"
        ? "production pairs"
        : "cluster-gold pairs (hand labels)") +
        ": n " +
        sub.length +
        ", AUC " +
        f(
          auc(
            sub.map((x) => x.s),
            sub.map((x) => x.same)
          ),
          3
        ) +
        ", at 0.5 tp " +
        c.tp +
        " fn " +
        c.fn +
        " fp " +
        c.fp +
        " tn " +
        c.tn
    );
  }
  const prod = pp.filter(
    (x) => x.p.origin === "merged" || x.p.origin === "hard-negative"
  );
  const [pfit, pheld] = splitHalf(prod);
  const pt = bestThreshold(
    pfit.map((x) => x.s),
    pfit.map((x) => x.same)
  );
  const pc = confusion(
    pheld.map((x) => x.s),
    pheld.map((x) => x.same),
    pt
  );
  say(
    "production pairs: threshold fit on even half " +
      pt +
      "; held-out odd half tp " +
      pc.tp +
      " fn " +
      pc.fn +
      " fp " +
      pc.fp +
      " tn " +
      pc.tn
  );
  const pairMs = lat("pair");
  const pairTok = mean(
    calls.filter((r) => r.job === "pair").map((r) => r.inputTokens)
  );
  const pairCost = mean(
    calls.filter((r) => r.job === "pair").map((r) => r.costUsd ?? Number.NaN)
  );
  say(
    "latency p50 " +
      f(percentile(pairMs, 0.5) / 1000, 1) +
      "s p95 " +
      f(percentile(pairMs, 0.95) / 1000, 1) +
      "s, avg input tokens " +
      f(pairTok, 0) +
      ", " +
      f(pairCost * 1000, 4) +
      " USD per 1k pairs"
  );
  for (const x of pp) {
    if (x.same !== x.s >= 0.5)
      dump.push({
        job: "same-event",
        id: x.id,
        stored: x.p.label,
        drex: Number(x.s.toFixed(2)),
        a: x.p.a.title,
        b: x.p.b.title,
        origin: x.p.origin,
      });
  }

  // -------- hand check
  const hc = arg("--handcheck");
  if (hc && existsSync(hc)) {
    const verdicts = JSON.parse(readFileSync(hc, "utf-8")) as Verdict[];
    say("\n## Hand-check of disagreements (" + verdicts.length + ")");
    for (const job of [...new Set(verdicts.map((v) => v.job))]) {
      const v = verdicts.filter((x) => x.job === job);
      const n = (w: string) => v.filter((x) => x.winner === w).length;
      say(
        job +
          ": " +
          v.length +
          " checked, drex right " +
          n("drex") +
          ", stored right " +
          n("stored") +
          ", both defensible " +
          n("both") +
          ", both wrong " +
          n("neither")
      );
    }
  }
  console.log(out.join("\n"));
  const dumpFile = arg("--dump-disagreements");
  if (dumpFile) writeFileSync(dumpFile, JSON.stringify(dump, null, 1));
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const command = process.argv[2];
  const main =
    command === "fetch"
      ? async () => fetchSample()
      : command === "fetch-reader"
        ? async () => fetchReader()
        : command === "run"
          ? run
          : command === "report"
            ? async () => report()
            : null;
  if (!main) {
    console.error("usage: drex-eval.ts fetch|run|report ...");
    process.exit(1);
  }
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
