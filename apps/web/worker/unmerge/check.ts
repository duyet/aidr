import {
  backsExisting,
  CLUSTER_GATE_VERSION,
  type GateHeadline,
  gateLlmClusters,
} from "../cluster-gate.js";
import {
  clusterPrompt,
  MAX_NEW_ITEMS_IN_CLUSTER_PROMPT,
  type NearMissLink,
} from "../cluster-llm.js";
import {
  addClusterRefs,
  type ClusterRefCounts,
  EMPTY_CLUSTER_REFS,
} from "../cluster-refs.js";
import type {
  Cluster,
  ClusterExistingInput,
  ClusterNewInput,
} from "../dedupe.js";
import { MERGE_CANDIDATE_LIMIT } from "../ingest/context.js";
import type { StoryRef } from "./twins.js";

export const CHECK_WINDOW_SEC = 7 * 86_400;

export const CHECK_DEFAULT_CALLS = 3;
export const CHECK_MAX_CALLS = 10;

export const CHECK_EXISTING_WINDOW = "within 7 days of the new items";

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export const CHECK_VERSION = fnv1a(
  `${CLUSTER_GATE_VERSION}\n${clusterPrompt(
    [{ i: 0, title: "new title", url: "https://new.example", source: "s" }],
    [{ id: "existing-id", title: "existing title" }],
    CHECK_EXISTING_WINDOW
  )}`
);

export function storyKey(ids: readonly string[]): string {
  return [...ids].sort().join(",");
}

type CheckVerdictKind = "clear" | "match";

export interface StoredCheck {
  story: string;
  version: number;
  verdict: CheckVerdictKind;
  matches: StoryRef[];
}

export const CHECKS_SQL =
  "SELECT story, version, verdict, matches FROM unmerge_checks";

function isStoryRef(value: unknown): value is StoryRef {
  if (!value || typeof value !== "object") return false;
  const ref = value as Record<string, unknown>;
  return (
    typeof ref.id === "string" &&
    typeof ref.source_id === "string" &&
    typeof ref.url === "string" &&
    typeof ref.title === "string" &&
    typeof ref.published_at === "number"
  );
}

export function parseChecks(
  rows: readonly Record<string, unknown>[]
): Map<string, StoredCheck> {
  const checks = new Map<string, StoredCheck>();
  for (const row of rows) {
    const verdict = row.verdict;
    if (verdict !== "clear" && verdict !== "match") continue;
    let matches: unknown;
    try {
      matches = JSON.parse(String(row.matches));
    } catch {
      continue;
    }
    if (!Array.isArray(matches) || !matches.every(isStoryRef)) continue;
    if (verdict === "match" && matches.length === 0) continue;
    checks.set(String(row.story), {
      story: String(row.story),
      version: Number(row.version),
      verdict,
      matches,
    });
  }
  return checks;
}

type CheckGate =
  | { kind: "clear" }
  | { kind: "unchecked" }
  | { kind: "match"; matches: StoryRef[] };

export function checkGate(
  checks: ReadonlyMap<string, StoredCheck>,
  ids: readonly string[],
  distinctFrom: readonly string[]
): CheckGate {
  const check = checks.get(storyKey(ids));
  if (!check || check.version !== CHECK_VERSION) return { kind: "unchecked" };
  const judged = new Set(distinctFrom);
  const matches = check.matches.filter((m) => !judged.has(m.id));
  return matches.length > 0 ? { kind: "match", matches } : { kind: "clear" };
}

export interface LiveRow extends StoryRef {
  translation: string | null;
}

export function checkWindowSql(from: number, to: number): string {
  return `SELECT i.id, i.source_id, i.url, i.title, i.published_at, i.source_lang,
  t.title AS translation
  FROM items i
  LEFT JOIN translations t ON t.item_id = i.id
    AND t.lang = CASE i.source_lang WHEN 'vi' THEN 'en' ELSE 'vi' END
  WHERE i.status = 'published'
    AND i.published_at BETWEEN ${Math.floor(from)} AND ${Math.floor(to)}
  ORDER BY i.published_at, i.id`;
}

export function parseLiveRows(
  rows: readonly Record<string, unknown>[]
): LiveRow[] {
  return rows.map((row) => {
    const sourceLang = (row.source_lang as string | null) ?? null;
    const translation = (row.translation as string | null) ?? null;
    return {
      id: String(row.id),
      source_id: String(row.source_id),
      url: String(row.url),
      title: String(row.title),
      published_at: Number(row.published_at),
      source_lang: sourceLang,
      title_en: sourceLang === "vi" ? translation : null,
      translation,
    };
  });
}

export interface CheckCandidate {
  story: string;
  rows: StoryRef[];
  from: number;
  to: number;
}

export function checkCandidate(rows: readonly StoryRef[]): CheckCandidate {
  const times = rows.map((row) => row.published_at);
  return {
    story: storyKey(rows.map((row) => row.id)),
    rows: [...rows],
    from: Math.min(...times) - CHECK_WINDOW_SEC,
    to: Math.max(...times) + CHECK_WINDOW_SEC,
  };
}

const headline = (row: StoryRef): GateHeadline => ({
  title: row.title,
  sourceId: row.source_id,
  url: row.url,
});

const liveHeadline = (row: LiveRow): GateHeadline => ({
  ...headline(row),
  translation: row.translation,
});

function distinctTitles(rows: readonly StoryRef[]): StoryRef[] {
  return [...new Map(rows.map((row) => [row.title, row])).values()];
}

export interface CheckWork {
  candidate: CheckCandidate;
  live: LiveRow[];
}

export function checkWork(
  candidates: readonly CheckCandidate[],
  live: readonly LiveRow[]
): CheckWork[] {
  const headlines = live.map((row) => [row, liveHeadline(row)] as const);
  return candidates.map((candidate) => {
    const members = distinctTitles(candidate.rows).map(headline);
    const own = new Set(candidate.rows.map((row) => row.id));
    return {
      candidate,
      live: headlines
        .filter(
          ([row, target]) =>
            !own.has(row.id) &&
            row.published_at >= candidate.from &&
            row.published_at <= candidate.to &&
            backsExisting(members, target)
        )
        .map(([row]) => row),
    };
  });
}

export interface CheckBatch {
  work: CheckWork[];
  chunks: LiveRow[][];
}

interface CheckLimits {
  newItems: number;
  existing: number;
}

const CHECK_LIMITS: CheckLimits = {
  newItems: MAX_NEW_ITEMS_IN_CLUSTER_PROMPT,
  existing: MERGE_CANDIDATE_LIMIT,
};

const byTime = (a: LiveRow, b: LiveRow) =>
  a.published_at - b.published_at || a.id.localeCompare(b.id);

function chunked(rows: readonly LiveRow[], size: number): LiveRow[][] {
  const out: LiveRow[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

export function planCheckBatches(
  work: readonly CheckWork[],
  limits: CheckLimits = CHECK_LIMITS
): CheckBatch[] {
  const sorted = work
    .filter((w) => w.live.length > 0)
    .sort(
      (a, b) =>
        a.candidate.from - b.candidate.from ||
        a.candidate.story.localeCompare(b.candidate.story)
    );
  const batches: CheckBatch[] = [];
  let current: CheckWork[] = [];
  let live = new Map<string, LiveRow>();
  let newItems = 0;
  const close = () => {
    if (current.length === 0) return;
    batches.push({
      work: current,
      chunks: chunked([...live.values()].sort(byTime), limits.existing),
    });
    current = [];
    live = new Map();
    newItems = 0;
  };
  for (const w of sorted) {
    const titles = distinctTitles(w.candidate.rows).length;
    const union = new Set([...live.keys(), ...w.live.map((row) => row.id)]);
    if (
      current.length > 0 &&
      (newItems + titles > limits.newItems || union.size > limits.existing)
    ) {
      close();
    }
    current.push(w);
    newItems += titles;
    for (const row of w.live) live.set(row.id, row);
    if (live.size > limits.existing) close();
  }
  close();
  return batches;
}

interface BatchPrompt {
  newItems: ClusterNewInput[];
  owner: Map<number, string>;
  calls: ClusterExistingInput[][];
}

export function batchPrompt(batch: CheckBatch): BatchPrompt {
  const newItems: ClusterNewInput[] = [];
  const owner = new Map<number, string>();
  for (const { candidate } of batch.work) {
    for (const row of distinctTitles(candidate.rows)) {
      const i = newItems.length;
      newItems.push({
        i,
        title: row.title,
        url: row.url,
        source: row.source_id,
      });
      owner.set(i, candidate.story);
    }
  }
  return {
    newItems,
    owner,
    calls: batch.chunks.map((chunk) =>
      chunk.map((row) => ({ id: row.id, title: row.title }))
    ),
  };
}

interface DroppedLink {
  id: string;
  title: string;
  reason: "gate" | "outside-window" | "near-miss";
}

export interface CheckVerdict {
  story: string;
  verdict: CheckVerdictKind;
  matches: StoryRef[];
  dropped: DroppedLink[];
  sent: string[];
}

const storyRefOf = ({ translation: _t, ...ref }: LiveRow): StoryRef => ref;

export function noEvidenceVerdict(work: CheckWork): CheckVerdict {
  return {
    story: work.candidate.story,
    verdict: "clear",
    matches: [],
    dropped: [],
    sent: [],
  };
}

export function judgeBatch(
  batch: CheckBatch,
  prompt: BatchPrompt,
  clusters: readonly Cluster[],
  nearMisses: readonly NearMissLink[] = []
): CheckVerdict[] {
  const perStory: Cluster[] = [];
  for (const cluster of clusters) {
    if (cluster.existing.length === 0) continue;
    const byStory = new Map<string, number[]>();
    for (const i of cluster.new) {
      const story = prompt.owner.get(i);
      if (story === undefined) continue;
      byStory.set(story, [...(byStory.get(story) ?? []), i]);
    }
    for (const indices of byStory.values()) {
      perStory.push({ new: indices, existing: [...cluster.existing] });
    }
  }
  const newHeadlines = new Map<number, GateHeadline>(
    prompt.newItems.map((item) => [
      item.i,
      { title: item.title, sourceId: item.source ?? "", url: item.url ?? "" },
    ])
  );
  const liveById = new Map<string, LiveRow>();
  for (const chunk of batch.chunks) {
    for (const row of chunk) liveById.set(row.id, row);
  }
  const gated = gateLlmClusters(
    perStory,
    newHeadlines,
    new Map([...liveById].map(([id, row]) => [id, liveHeadline(row)]))
  );
  const kept = new Map<string, Set<string>>();
  const dropped = new Map<string, Map<string, DroppedLink>>();
  const drop = (story: string, id: string, reason: DroppedLink["reason"]) => {
    const list = dropped.get(story) ?? new Map<string, DroppedLink>();
    if (!list.has(id)) {
      list.set(id, { id, title: liveById.get(id)?.title ?? "", reason });
    }
    dropped.set(story, list);
  };
  const windowOf = new Map(
    batch.work.map((w) => [w.candidate.story, new Set(w.live.map((r) => r.id))])
  );
  for (const cluster of gated.clusters) {
    const story = prompt.owner.get(cluster.new[0]) as string;
    for (const id of cluster.existing) {
      if (windowOf.get(story)?.has(id)) {
        kept.set(story, (kept.get(story) ?? new Set()).add(id));
      } else {
        drop(story, id, "outside-window");
      }
    }
  }
  for (const { existingId, newIndices } of gated.rejected) {
    drop(prompt.owner.get(newIndices[0]) as string, existingId, "gate");
  }
  for (const miss of nearMisses) {
    for (const i of miss.new) {
      const story = prompt.owner.get(i);
      if (story !== undefined) drop(story, miss.existing, "near-miss");
    }
  }
  return batch.work.map(({ candidate, live }) => {
    const ids = kept.get(candidate.story) ?? new Set<string>();
    const matches = live.filter((row) => ids.has(row.id)).map(storyRefOf);
    return {
      story: candidate.story,
      verdict: matches.length > 0 ? "match" : "clear",
      matches,
      dropped: [...(dropped.get(candidate.story)?.values() ?? [])].filter(
        (link) => !ids.has(link.id)
      ),
      sent: live.map((row) => row.id),
    };
  });
}

export type CheckStop =
  | "call-cap"
  | "time-budget"
  | "rate-limited"
  | "chain-exhausted"
  | "bad-output";

export interface CheckRunResult {
  operationId: string;
  calls: number;
  stored: { noEvidence: number; clear: number; match: number };
  pending: number;
  pendingCalls: number;
  stoppedBy: CheckStop | null;
  failure?: string;
  refs: ClusterRefCounts;
}

export const CHECK_BACKOFF_MS = 150_000;
const CHECK_BACKOFF_MAX_MS = 15 * 60_000;
const CHECK_RATE_LIMIT_STOPS = 3;

interface DriveResult {
  requests: number;
  calls: number;
  stored: CheckRunResult["stored"];
  refs: ClusterRefCounts;
  finished: boolean;
  stoppedBy: CheckStop | "budget" | null;
  failure?: string;
}

export async function driveCheck(options: {
  budget: number;
  perRequest: number;
  request: (maxCalls: number) => Promise<CheckRunResult>;
  sleep: (ms: number) => Promise<void>;
  report: (line: string) => void;
}): Promise<DriveResult> {
  const out: DriveResult = {
    requests: 0,
    calls: 0,
    stored: { noEvidence: 0, clear: 0, match: 0 },
    refs: EMPTY_CLUSTER_REFS,
    finished: false,
    stoppedBy: "budget",
  };
  let backoff = CHECK_BACKOFF_MS;
  let rateLimited = 0;
  while (out.calls < options.budget) {
    const result = await options.request(
      Math.min(options.perRequest, options.budget - out.calls)
    );
    out.requests++;
    out.calls += result.calls;
    out.stored.noEvidence += result.stored.noEvidence;
    out.stored.clear += result.stored.clear;
    out.stored.match += result.stored.match;
    out.refs = addClusterRefs(out.refs, result.refs);
    options.report(
      `check ${result.operationId}: ${result.calls} call(s), stored ${JSON.stringify(result.stored)}, refs ${JSON.stringify(result.refs)}, ${result.pending} stories were waiting (${result.pendingCalls} calls)${result.stoppedBy ? `, stopped by ${result.stoppedBy}` : ""}; ${out.calls}/${options.budget} calls used`
    );
    if (result.pending === 0) {
      return { ...out, finished: true, stoppedBy: null };
    }
    if (
      result.stoppedBy === "chain-exhausted" ||
      result.stoppedBy === "bad-output"
    ) {
      return { ...out, stoppedBy: result.stoppedBy, failure: result.failure };
    }
    if (result.stoppedBy === "rate-limited") {
      rateLimited++;
      if (rateLimited >= CHECK_RATE_LIMIT_STOPS) {
        return { ...out, stoppedBy: "rate-limited", failure: result.failure };
      }
      options.report(`rate-limited: waiting ${backoff / 1000}s`);
      await options.sleep(backoff);
      backoff = Math.min(backoff * 2, CHECK_BACKOFF_MAX_MS);
      continue;
    }
    rateLimited = 0;
    backoff = CHECK_BACKOFF_MS;
    if (result.calls === 0 && result.stoppedBy === "call-cap") {
      return { ...out, stoppedBy: "call-cap" };
    }
  }
  return out;
}
