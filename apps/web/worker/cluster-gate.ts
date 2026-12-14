import {
  type Cluster,
  evidenceTokens,
  isTitleNearDuplicate,
  normalizeTitleForDedupe,
  unionFind,
} from "./dedupe.js";
import type { HealthIssue } from "./health.js";
import { officialSourceFor } from "./sources/catalog.js";
import { looksVietnamese } from "./tldr-lang.js";

export const CLUSTER_GATE_VERSION = 1;

export interface GateHeadline {
  title: string;
  sourceId: string;
  url: string;
  translation?: string | null;
}

interface HeadlineFacts {
  orgs: string[];
  evidence: Set<string>;
  translationEvidence: Set<string> | null;
}

const factsCache = new WeakMap<GateHeadline, HeadlineFacts>();

function factsOf(item: GateHeadline): HeadlineFacts {
  let facts = factsCache.get(item);
  if (!facts) {
    facts = {
      orgs: (officialSourceFor(item.sourceId, item.url)?.official ?? [])
        .map(normalizeTitleForDedupe)
        .filter((name) => name.length > 0),
      evidence: evidenceTokens(item.title),
      translationEvidence: item.translation
        ? evidenceTokens(item.translation)
        : null,
    };
    factsCache.set(item, facts);
  }
  return facts;
}

function namesOfficialOrg(title: string, item: GateHeadline): boolean {
  const { orgs } = factsOf(item);
  if (orgs.length === 0) return false;
  const text = ` ${normalizeTitleForDedupe(title)} `;
  return orgs.some((name) => text.includes(` ${name} `));
}

function sharesStoryEvidence(
  member: GateHeadline,
  target: GateHeadline
): boolean {
  if (namesOfficialOrg(member.title, target)) return true;
  if (namesOfficialOrg(target.title, member)) return true;
  if (isTitleNearDuplicate(member.title, target.title)) return true;
  const tokens = factsOf(member).evidence;
  const { evidence, translationEvidence } = factsOf(target);
  return [evidence, translationEvidence].some((headline) => {
    if (!headline) return false;
    for (const token of headline) {
      if (tokens.has(token)) return true;
    }
    return false;
  });
}

function judgedFor<T extends GateHeadline>(
  members: readonly T[],
  target: GateHeadline
): readonly T[] {
  const vietnamese = looksVietnamese(target.title);
  const comparable = members.filter(
    (m) => looksVietnamese(m.title) === vietnamese
  );
  return comparable.length > 0 ? comparable : members;
}

export function backsExisting(
  members: readonly GateHeadline[],
  target: GateHeadline
): boolean {
  return judgedFor(members, target).some((m) => sharesStoryEvidence(m, target));
}

interface ClusterGateRejection {
  existingId: string;
  newIndices: number[];
}

export interface GatedClusters {
  clusters: Cluster[];
  proposed: number;
  rejected: ClusterGateRejection[];
  detached: number[];
}

export function gateLlmClusters(
  clusters: readonly Cluster[],
  newItems: ReadonlyMap<number, GateHeadline>,
  existing: ReadonlyMap<string, GateHeadline>
): GatedClusters {
  const out: Cluster[] = [];
  const rejected: ClusterGateRejection[] = [];
  const detached: number[] = [];
  let proposed = 0;
  for (const cluster of clusters) {
    if (cluster.new.length === 0) continue;
    const members = cluster.new.flatMap((i) => {
      const headline = newItems.get(i);
      return headline ? [{ ...headline, i }] : [];
    });
    const uf = unionFind();
    for (const m of members) uf.ensure(`n:${m.i}`);
    for (let a = 0; a < members.length; a++) {
      for (let b = a + 1; b < members.length; b++) {
        if (sharesStoryEvidence(members[a], members[b])) {
          uf.union(`n:${members[a].i}`, `n:${members[b].i}`);
        }
      }
    }
    for (const id of cluster.existing) {
      proposed++;
      const target = existing.get(id);
      const backers = target
        ? judgedFor(members, target).filter((m) =>
            sharesStoryEvidence(m, target)
          )
        : [];
      if (backers.length === 0) {
        rejected.push({ existingId: id, newIndices: [...cluster.new] });
        continue;
      }
      for (const m of backers) uf.union(`n:${m.i}`, `e:${id}`);
    }
    const parts = new Map<string, Cluster>();
    for (const m of members) {
      const root = uf.find(`n:${m.i}`);
      const part = parts.get(root) ?? { new: [], existing: [] };
      part.new.push(m.i);
      parts.set(root, part);
    }
    for (const id of cluster.existing) {
      const part = parts.get(uf.find(`e:${id}`));
      if (part && !part.existing.includes(id)) part.existing.push(id);
    }
    for (const part of parts.values()) {
      if (part.new.length + part.existing.length >= 2) out.push(part);
      else if (cluster.new.length > 1) detached.push(...part.new);
    }
  }
  return { clusters: out, proposed, rejected, detached };
}

interface ModelClusterGate {
  proposed: number;
  rejected: number;
}

export type ClusterGateTally = Record<string, ModelClusterGate>;

export const CLUSTER_GATE_MIN_PROPOSED = 20;
export const CLUSTER_GATE_ALERT_RATE = 0.1;

export const CLUSTER_GATE_KEY_PREFIX = "cluster-unrelated:";

export function clusterGateKey(model: string): string {
  return `${CLUSTER_GATE_KEY_PREFIX}${model}`;
}

function add(into: ClusterGateTally, model: string, counts: ModelClusterGate) {
  const m = into[model] ?? { proposed: 0, rejected: 0 };
  into[model] = {
    proposed: m.proposed + counts.proposed,
    rejected: m.rejected + counts.rejected,
  };
}

export function tallyClusterGate(
  model: string | null,
  gated: Pick<GatedClusters, "proposed" | "rejected">
): ClusterGateTally {
  if (!model || gated.proposed === 0) return {};
  return {
    [model]: { proposed: gated.proposed, rejected: gated.rejected.length },
  };
}

export function mergeClusterGate(
  ...tallies: readonly ClusterGateTally[]
): ClusterGateTally {
  const out: ClusterGateTally = {};
  for (const tally of tallies) {
    for (const [model, counts] of Object.entries(tally))
      add(out, model, counts);
  }
  return out;
}

const count = (v: unknown): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;

export function parseClusterGate(json: unknown): ClusterGateTally {
  let value = json;
  if (typeof json === "string") {
    try {
      value = JSON.parse(json);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const tally: ClusterGateTally = {};
  for (const [model, counts] of Object.entries(value)) {
    if (!counts || typeof counts !== "object") continue;
    const { proposed, rejected } = counts as Record<string, unknown>;
    const p = count(proposed);
    if (p === 0) continue;
    tally[model] = { proposed: p, rejected: Math.min(count(rejected), p) };
  }
  return tally;
}

function pct(m: ModelClusterGate): string {
  return `${Math.round((m.rejected / m.proposed) * 100)}%`;
}

function clusterGateLines(tally: ClusterGateTally): string[] {
  return Object.entries(tally)
    .sort((a, b) => b[1].proposed - a[1].proposed)
    .map(([model, m]) => `${model}: ${m.rejected}/${m.proposed} (${pct(m)})`);
}

function overAlertRate(m: ModelClusterGate): boolean {
  return (
    m.proposed >= CLUSTER_GATE_MIN_PROPOSED &&
    m.rejected / m.proposed > CLUSTER_GATE_ALERT_RATE
  );
}

export interface ClusterGateAuditRow {
  model: string;
  proposed: number;
  rejected: number;
  rate: number;
  alerting: boolean;
}

export function auditClusterGate(
  ...tallies: readonly ClusterGateTally[]
): ClusterGateAuditRow[] {
  return Object.entries(mergeClusterGate(...tallies))
    .sort((a, b) => b[1].proposed - a[1].proposed)
    .map(([model, m]) => ({
      model,
      proposed: m.proposed,
      rejected: m.rejected,
      rate: Math.round((m.rejected / m.proposed) * 1000) / 1000,
      alerting: overAlertRate(m),
    }));
}

export function evaluateClusterGate(
  tally: ClusterGateTally,
  alerted: ReadonlySet<string>
): HealthIssue[] {
  const issues: HealthIssue[] = [];
  for (const [model, m] of Object.entries(tally)) {
    if (!overAlertRate(m)) continue;
    const key = clusterGateKey(model);
    if (alerted.has(key)) continue;
    issues.push({
      key,
      severity: "warning",
      title: "Cluster model links unrelated stories",
      detail: `${model} linked ${m.rejected} of ${m.proposed} existing stories to new items with no shared evidence in 24h (${pct(m)}, alert above ${CLUSTER_GATE_ALERT_RATE * 100}%); the gate kept them apart`,
      evidence: clusterGateLines(tally),
    });
  }
  return issues;
}
