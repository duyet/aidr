import { chunk } from "../chunk.js";
import { backsExisting, type GateHeadline } from "../cluster-gate.js";
import { mapWithConcurrency } from "../concurrency.js";
import { type Cluster, isLaterDevelopment, unionFind } from "../dedupe.js";
import type { Env } from "../types.js";
import {
  EMBEDDING_MODEL,
  type SemanticConfig,
  type SemanticMode,
  semanticConfig,
} from "./config.js";
import { cosine, embedTexts, storyText, withTimeout } from "./embed.js";
import { reserveUsage } from "./usage.js";

/** A stored vector may not be searchable for this long after its upsert. */
export const VECTOR_SETTLE_SEC = 300;
const MAX_UNSETTLED = 60;
const EMBED_TIMEOUT_MS = 20_000;
const QUERY_TIMEOUT_MS = 10_000;
const QUERY_CONCURRENCY = 5;
const QUERY_TOP_K = 10;
const PAIRS_PER_ITEM = 3;

/**
 * duplicate: at or above the duplicate threshold and past every guard.
 * guarded: scores as a duplicate, but a guard asks for a second opinion.
 * ambiguous: between the thresholds. different: below both.
 */
type Verdict = "duplicate" | "guarded" | "ambiguous" | "different";

export interface SemanticNewItem extends GateHeadline {
  i: number;
  id: string;
  summary?: string | null;
}

export interface SemanticExisting extends GateHeadline {
  id: string;
}

export interface SemanticPair {
  i: number;
  other: { i: number } | { id: string };
  score: number;
  verdict: Verdict;
}

export interface SemanticPlan {
  mode: SemanticMode;
  /** Every new item was compared with every recent story. Only then may the
   * plan change what the pipeline does. */
  complete: boolean;
  reason: string;
  pairs: SemanticPair[];
  /** Confirmed duplicates. Empty unless `complete`. */
  clusters: Cluster[];
  /** New items the cluster model still has to judge. */
  needsModel: Set<number>;
}

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;

/** "v0.2.1 released" and "v0.2.2 released" embed almost alike. */
export function numbersDisagree(a: string, b: string): boolean {
  const left = new Set(a.match(NUMBER_RE));
  const right = new Set(b.match(NUMBER_RE));
  if (left.size === 0 && right.size === 0) return false;
  return left.size !== right.size || [...left].some((n) => !right.has(n));
}

function guarded(a: GateHeadline, b: GateHeadline): boolean {
  return (
    !backsExisting([a], b) ||
    numbersDisagree(a.title, b.title) ||
    isLaterDevelopment(a.title) !== isLaterDevelopment(b.title)
  );
}

export function judgePair(
  score: number,
  a: GateHeadline,
  b: GateHeadline,
  config: Pick<SemanticConfig, "duplicateMin" | "differentMax">
): Verdict {
  if (score < config.differentMax) return "different";
  if (score < config.duplicateMin) return "ambiguous";
  return guarded(a, b) ? "guarded" : "duplicate";
}

/**
 * Splits new items into settled ones and ones the model must judge. New items
 * joined by any pair above the lower threshold travel together: sending one
 * side alone would hide its partner from the model.
 */
export function settle(
  newItems: readonly SemanticNewItem[],
  pairs: readonly SemanticPair[],
  unknown: ReadonlySet<number>
): { clusters: Cluster[]; needsModel: Set<number> } {
  const groups = unionFind();
  const duplicates = unionFind();
  const key = (other: SemanticPair["other"]) =>
    "i" in other ? `n:${other.i}` : `e:${other.id}`;
  for (const { i } of newItems) {
    groups.ensure(`n:${i}`);
    duplicates.ensure(`n:${i}`);
  }
  const open = new Set(unknown);
  const bestExisting = new Map<number, SemanticPair>();
  for (const pair of pairs) {
    if (pair.verdict === "different") continue;
    if ("i" in pair.other) groups.union(`n:${pair.i}`, key(pair.other));
    if (pair.verdict !== "duplicate") {
      open.add(pair.i);
    } else if ("i" in pair.other) {
      duplicates.union(`n:${pair.i}`, key(pair.other));
    } else {
      const best = bestExisting.get(pair.i);
      if (!best || pair.score > best.score) bestExisting.set(pair.i, pair);
    }
  }
  const openGroups = new Set([...open].map((i) => groups.find(`n:${i}`)));
  const needsModel = new Set(
    newItems
      .map(({ i }) => i)
      .filter((i) => openGroups.has(groups.find(`n:${i}`)))
  );

  const byRoot = new Map<string, Cluster>();
  for (const { i } of newItems) {
    const root = duplicates.find(`n:${i}`);
    const cluster = byRoot.get(root) ?? { new: [], existing: [] };
    cluster.new.push(i);
    const existing = bestExisting.get(i)?.other;
    if (
      existing &&
      "id" in existing &&
      !cluster.existing.includes(existing.id)
    ) {
      cluster.existing.push(existing.id);
    }
    byRoot.set(root, cluster);
  }
  return {
    clusters: [...byRoot.values()].filter(
      (c) => c.new.length + c.existing.length >= 2
    ),
    needsModel,
  };
}

async function unsettledStories(
  db: D1Database,
  recent: readonly SemanticExisting[],
  nowSec: number
): Promise<SemanticExisting[]> {
  const settled = new Set<string>();
  for (const part of chunk(recent, 90)) {
    const { results } = await db
      .prepare(
        `SELECT item_id FROM story_vectors
          WHERE model = ? AND embedded_at <= ?
            AND item_id IN (${part.map(() => "?").join(",")})`
      )
      .bind(
        EMBEDDING_MODEL,
        nowSec - VECTOR_SETTLE_SEC,
        ...part.map((r) => r.id)
      )
      .all<{ item_id: string }>();
    for (const row of results ?? []) settled.add(row.item_id);
  }
  return recent.filter((r) => !settled.has(r.id));
}

async function summariesOf(
  db: D1Database,
  ids: readonly string[]
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const part of chunk(ids, 90)) {
    const { results } = await db
      .prepare(
        `SELECT id, summary FROM items WHERE id IN (${part.map(() => "?").join(",")})`
      )
      .bind(...part)
      .all<{ id: string; summary: string | null }>();
    for (const row of results ?? []) out.set(row.id, row.summary);
  }
  return out;
}

function emptyPlan(
  mode: SemanticMode,
  newItems: readonly SemanticNewItem[],
  reason: string
): SemanticPlan {
  return {
    mode,
    complete: false,
    reason,
    pairs: [],
    clusters: [],
    needsModel: new Set(newItems.map(({ i }) => i)),
  };
}

/**
 * Compares each new item with the other new ones in memory and with recent
 * stories through Vectorize. Never throws: any gap leaves `complete` false,
 * and the caller then keeps today's path.
 */
export async function planSemanticDedupe(
  env: Env,
  newItems: readonly SemanticNewItem[],
  recent: readonly SemanticExisting[],
  sinceSec: number,
  nowMs: number
): Promise<SemanticPlan> {
  const config = semanticConfig(env);
  const mode = config.dedupe;
  if (mode === "off") return emptyPlan(mode, newItems, "flag off");
  if (!env.AI) return emptyPlan(mode, newItems, "AI binding missing");
  if (newItems.length === 0) return emptyPlan(mode, newItems, "no new items");
  try {
    const missing = await unsettledStories(
      env.DB,
      recent,
      Math.floor(nowMs / 1000)
    );
    const index = env.STORY_VECTORS;
    const inMemory = missing.length <= MAX_UNSETTLED ? missing : [];
    const needsIndex = recent.length > missing.length;
    let gap = "";
    if (missing.length > MAX_UNSETTLED) {
      gap = `${missing.length} recent stories are not indexed`;
    } else if (needsIndex && !index) {
      gap = "Vectorize binding missing";
    }

    const texts = newItems.map((item) => storyText(item.title, item.summary));
    if (inMemory.length > 0) {
      const summaries = await summariesOf(
        env.DB,
        inMemory.map((r) => r.id)
      );
      texts.push(
        ...inMemory.map((r) => storyText(r.title, summaries.get(r.id)))
      );
    }
    if (
      !(await reserveUsage(
        env.DB,
        "texts",
        texts.length,
        config.dailyTexts,
        nowMs
      ))
    ) {
      return emptyPlan(mode, newItems, "daily text cap reached");
    }
    const vectors = await embedTexts(env, texts, EMBED_TIMEOUT_MS);
    const pairs: SemanticPair[] = [];
    for (let a = 0; a < newItems.length; a++) {
      for (let b = a + 1; b < newItems.length; b++) {
        const score = cosine(vectors[a], vectors[b]);
        const verdict = judgePair(score, newItems[a], newItems[b], config);
        pairs.push({
          i: newItems[a].i,
          other: { i: newItems[b].i },
          score,
          verdict,
        });
      }
      for (const [at, story] of inMemory.entries()) {
        const score = cosine(vectors[a], vectors[newItems.length + at]);
        pairs.push({
          i: newItems[a].i,
          other: { id: story.id },
          score,
          verdict: judgePair(score, newItems[a], story, config),
        });
      }
    }

    const unknown = new Set<number>();
    if (needsIndex && index) {
      if (
        await reserveUsage(
          env.DB,
          "queries",
          newItems.length,
          config.dailyQueries,
          nowMs
        )
      ) {
        const byId = new Map(recent.map((r) => [r.id, r]));
        const inMemoryIds = new Set(inMemory.map((r) => r.id));
        const found = await mapWithConcurrency(
          [...newItems],
          QUERY_CONCURRENCY,
          (_, at) =>
            withTimeout(
              index.query(vectors[at], {
                topK: QUERY_TOP_K,
                // Full-precision scores; without values they are approximate.
                returnValues: true,
                filter: { published_at: { $gte: sinceSec } },
              }),
              QUERY_TIMEOUT_MS,
              "vector query"
            )
        );
        for (const [at, { matches }] of found.entries()) {
          const item = newItems[at];
          // A full page that is still close may hide a pair a guard would
          // hold back, so the model judges the item.
          const last = matches.at(-1);
          if (
            last &&
            matches.length >= QUERY_TOP_K &&
            last.score >= config.differentMax
          ) {
            unknown.add(item.i);
          }
          for (const { id, score } of matches) {
            if (id === item.id || inMemoryIds.has(id)) continue;
            const story = byId.get(id);
            if (story) {
              pairs.push({
                i: item.i,
                other: { id },
                score,
                verdict: judgePair(score, item, story, config),
              });
            } else if (score >= config.differentMax) {
              // Close to a story outside the window the merge can use.
              unknown.add(item.i);
            }
          }
        }
      } else {
        gap ||= "daily query cap reached";
      }
    }

    const settled = settle(newItems, pairs, unknown);
    if (gap) return { ...emptyPlan(mode, newItems, gap), pairs };
    return { mode, complete: true, reason: "", pairs, ...settled };
  } catch (error) {
    console.error("semantic dedupe failed:", error);
    return emptyPlan(mode, newItems, "comparison failed");
  }
}

function sameCluster(
  clusters: readonly Cluster[],
  i: number,
  other: SemanticPair["other"]
): boolean {
  return clusters.some(
    (c) =>
      c.new.includes(i) &&
      ("i" in other ? c.new.includes(other.i) : c.existing.includes(other.id))
  );
}

interface StoredPair {
  itemId: string;
  otherId: string;
  otherKind: "new" | "existing";
  score: number | null;
  verdict: Verdict | "missed";
  merged: boolean;
}

/** The closest pairs per item, plus every pair the pipeline merged. */
export function pairsToStore(
  plan: SemanticPlan,
  newItems: readonly SemanticNewItem[],
  clusters: readonly Cluster[]
): StoredPair[] {
  const idOf = new Map(newItems.map((item) => [item.i, item.id]));
  const out = new Map<string, StoredPair>();
  const put = (row: StoredPair) => {
    const key = `${row.itemId} ${row.otherId}`;
    if (!out.has(key)) out.set(key, row);
  };
  const kept = new Map<number, number>();
  // A pair of new items is one of the closest of either side.
  const take = (pair: SemanticPair) => {
    const sides = "i" in pair.other ? [pair.i, pair.other.i] : [pair.i];
    const counts = sides.map((i) => kept.get(i) ?? 0);
    for (const [at, i] of sides.entries()) kept.set(i, counts[at] + 1);
    return counts.some((n) => n < PAIRS_PER_ITEM);
  };
  for (const pair of [...plan.pairs].sort((a, b) => b.score - a.score)) {
    const merged = sameCluster(clusters, pair.i, pair.other);
    if (!take(pair) && !merged) continue;
    const itemId = idOf.get(pair.i);
    const otherId = "i" in pair.other ? idOf.get(pair.other.i) : pair.other.id;
    if (!itemId || !otherId) continue;
    put({
      itemId,
      otherId,
      otherKind: "i" in pair.other ? "new" : "existing",
      score: Math.round(pair.score * 10_000) / 10_000,
      verdict: pair.verdict,
      merged,
    });
  }
  for (const cluster of clusters) {
    for (const i of cluster.new) {
      const itemId = idOf.get(i);
      if (!itemId) continue;
      for (const otherId of cluster.existing) {
        put({
          itemId,
          otherId,
          otherKind: "existing",
          score: null,
          verdict: "missed",
          merged: true,
        });
      }
    }
  }
  return [...out.values()];
}

/** Calibration data for scripts/review/semantic.ts. Never throws. */
export async function storeSemanticPairs(
  env: Env,
  plan: SemanticPlan,
  newItems: readonly SemanticNewItem[],
  clusters: readonly Cluster[],
  context: { runId: string; llmModel: string | null; nowMs: number }
): Promise<void> {
  if (plan.pairs.length === 0) return;
  const nowSec = Math.floor(context.nowMs / 1000);
  const itemIndex = new Map(newItems.map((item) => [item.id, item.i]));
  try {
    const insert = env.DB.prepare(
      `INSERT OR REPLACE INTO semantic_pairs
         (item_id, other_id, other_kind, score, verdict, merged, llm_model,
          mode, complete, run_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const skipped = (id: string) =>
      plan.mode === "on" &&
      plan.complete &&
      !plan.needsModel.has(itemIndex.get(id) ?? -1);
    const statements = pairsToStore(plan, newItems, clusters).map((row) =>
      insert.bind(
        row.itemId,
        row.otherId,
        row.otherKind,
        row.score,
        row.verdict,
        row.merged ? 1 : 0,
        skipped(row.itemId) ? null : context.llmModel,
        plan.mode,
        plan.complete ? 1 : 0,
        context.runId,
        nowSec
      )
    );
    for (const batch of chunk(statements, 50)) await env.DB.batch(batch);
  } catch (error) {
    console.error("semantic pairs not stored:", error);
  }
}

export function semanticSummary(
  plan: SemanticPlan,
  newCount: number
): { action: string; reason: string } {
  if (!plan.complete) {
    return {
      action: "skipped",
      reason: `${plan.mode}: ${plan.reason}; the model judged every item`,
    };
  }
  const joined = plan.clusters.reduce((n, c) => n + c.new.length, 0);
  const saved = newCount - plan.needsModel.size;
  const counts = `${joined} in duplicate groups, ${saved} of ${newCount} settled without the model`;
  return plan.mode === "on"
    ? { action: "applied", reason: counts }
    : { action: "shadow", reason: `would have: ${counts}` };
}
