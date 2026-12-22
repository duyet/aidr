import {
  buildMediaManifest,
  canonicalizeMediaUrl,
  type MediaAsset,
  type MediaManifest,
} from "./media.js";
import { hasReaderEngagement, type RankMember } from "./ranking.js";
import { officialSourceFor } from "./sources/catalog.js";
import type { FetchedItemSource } from "./sources/types.js";
import { looksVietnamese } from "./tldr-lang.js";
import { extractTitleEntities } from "./topic-learning.js";
import { unionTopics } from "./topics.js";

export interface ClusterNewInput {
  i: number;
  title: string;
  url?: string;
  source?: string;
}

export interface ClusterExistingInput {
  id: string;
  title: string;
  url?: string;
}

export interface Cluster {
  new: number[];
  existing: string[];
}

const TITLE_DUP_JACCARD = 0.5;
const TITLE_DUP_MIN_SHARED = 3;
const TITLE_DUP_STRONG_OVERLAP = 0.72;
const TITLE_DUP_STRONG_MIN_SHARED = 2;

const TITLE_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "for",
  "to",
  "of",
  "in",
  "on",
  "at",
  "its",
  "it",
  "and",
  "or",
  "over",
  "more",
  "than",
  "since",
  "by",
  "with",
  "from",
  "as",
  "is",
  "are",
  "times",
  "time",
  "into",
  "after",
  "before",
  "about",
  "vs",
]);

export const foldDiacritics = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

export function normalizeTitleForDedupe(title: string): string {
  return foldDiacritics(title.normalize("NFKD").toLowerCase())
    .replace(/^update:\s*/i, "")
    .replace(/[“”"'`’]/g, "")
    .replace(/[$€£]/g, "")
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:billion|bn)\b/g, "$1b")
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:million|mn)\b/g, "$1m")
    .replace(/\b(\d+(?:\.\d+)?)[x×]\b/g, "$1")
    .replace(/\bfive\b/g, "5")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function significantTitleTokens(title: string): Set<string> {
  const out = new Set<string>();
  for (const tok of normalizeTitleForDedupe(title).split(" ")) {
    if (!tok || tok.length < 2 || TITLE_STOPWORDS.has(tok)) continue;
    const stemmed =
      tok.length > 3 && tok.endsWith("s") ? tok.slice(0, -1) : tok;
    out.add(stemmed);
  }
  return out;
}

const wordSet = (list: string) => new Set(list.trim().split(/\s+/));

const COMMON_WORDS = wordSet(`
a an the for to of in on at its it and or over more than since by with from
as is are times time into after before about vs
new first says say said your you that this these those via how what why who
when where which use uses used using can could will would may might not now
out just has have had help helps without their they them his her our own but
all also most next back top real need needs find turn end get gets make makes
one two three year years day days week weeks month here heres there then still
even only other some any every many much very like
agent agents agentic model models data launch launches launched release
releases released tool tools system systems llm llms user users code language
learning intelligence machine source center ais show report reports
raise raises raised hit hits cut cuts beat beats run runs warn warns add adds
debut debuts introduce introduces introducing
build builds building plan plans usd
`);

const VIETNAMESE_FUNCTION_SYLLABLES = wordSet(`
cua cac cho va voi la duoc co trong nhung mot nay do da se khi khong tu tai ve
theo de bang sau ai nhu thi ma vi den len vao hon nhieu dang cung van chi lai
rat moi ra usd ty trieu nam ngay thang
`);

const VIETNAMESE_COMMON_PAIRS = new Set(
  `mo hinh, du lieu, xay dung, dau tien, trung tam, tam du, phat trien,
  nghien cuu, nha nghien, huy dong, cong cu, nguoi dung, tinh nang, cong nghe,
  ung dung, su dung, he thong, ma nguon, nguon mo, ngon ngu, ke hoach, ho tro,
  cong bo, gioi thieu, phat hanh, tri tue, nhan tao, bao cao, show hn,
  viet nam, trung quoc, sang tao`
    .split(",")
    .map((pair) => pair.trim().replace(/\s+/g, " "))
);

const VIETNAMESE_SYLLABLE =
  /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdghklmnprstvx])?[aeiouy]{1,3}(ch|ng|nh|[cmnpt])?$/;
const NUMBER = /^\d+$/;
const YEAR = /^(19|20)\d\d$/;

function standalone(word: string): string | undefined {
  if (NUMBER.test(word)) {
    return Number(word) >= 100 && !YEAR.test(word) ? word : undefined;
  }
  if (/\d/.test(word)) return word;
  if (word.length < 3 || COMMON_WORDS.has(word)) return undefined;
  const stem = word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
  return COMMON_WORDS.has(stem) ? undefined : stem;
}

export function evidenceTokens(title: string): Set<string> {
  const out = new Set<string>();
  const composed = title.normalize("NFC");
  const vietnamese = looksVietnamese(composed);
  const text = composed
    .toLowerCase()
    .replace(/^update:\s*/, "")
    .replace(/[“”"'`’]/g, "")
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:billion|bn)\b/g, "$1b")
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:million|mn)\b/g, "$1m");
  for (const phrase of text.split(/[^\p{L}\p{N}\s]+/u)) {
    const words = phrase.split(/\s+/).filter(Boolean);
    for (const word of words) {
      if (
        vietnamese &&
        (looksVietnamese(word) || VIETNAMESE_SYLLABLE.test(word))
      ) {
        continue;
      }
      const token = standalone(foldDiacritics(word));
      if (token) out.add(token);
    }
    if (!vietnamese) continue;
    const folded = words.map(foldDiacritics);
    for (let i = 1; i < folded.length; i++) {
      const pair = [folded[i - 1], folded[i]];
      if (
        pair.some((w) => VIETNAMESE_FUNCTION_SYLLABLES.has(w) || NUMBER.test(w))
      ) {
        continue;
      }
      const joined = pair.join(" ");
      if (!VIETNAMESE_COMMON_PAIRS.has(joined)) out.add(joined);
    }
  }
  return out;
}

export function titleSimilarity(a: string, b: string): number {
  const na = normalizeTitleForDedupe(a);
  const nb = normalizeTitleForDedupe(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = significantTitleTokens(a);
  const tb = significantTitleTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  return inter / (ta.size + tb.size - inter);
}

export function isTitleNearDuplicate(a: string, b: string): boolean {
  const na = normalizeTitleForDedupe(a);
  const nb = normalizeTitleForDedupe(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = significantTitleTokens(a);
  const tb = significantTitleTokens(b);
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  const smaller = Math.min(ta.size, tb.size);
  const jaccard = inter / (ta.size + tb.size - inter);
  const overlap = inter / smaller;
  const similar =
    (inter >= TITLE_DUP_MIN_SHARED &&
      (jaccard >= TITLE_DUP_JACCARD || overlap >= TITLE_DUP_JACCARD)) ||
    (inter >= TITLE_DUP_STRONG_MIN_SHARED &&
      overlap >= TITLE_DUP_STRONG_OVERLAP);
  if (!similar) return false;
  if (inter >= TITLE_DUP_MIN_SHARED && inter === smaller) return true;
  const evidence = evidenceTokens(a);
  for (const token of evidenceTokens(b)) {
    if (evidence.has(token)) return true;
  }
  return false;
}

type UfKey = string;

export function unionFind() {
  const parent = new Map<UfKey, UfKey>();
  const find = (key: UfKey): UfKey => {
    const current = parent.get(key) ?? key;
    if (current !== key) {
      const root = find(current);
      parent.set(key, root);
      return root;
    }
    return current;
  };
  const union = (a: UfKey, b: UfKey) => {
    const pa = find(a);
    const pb = find(b);
    if (pa !== pb) parent.set(pa, pb);
  };
  const ensure = (key: UfKey) => {
    if (!parent.has(key)) parent.set(key, key);
  };
  return { find, union, ensure };
}

function emitClusters(
  uf: ReturnType<typeof unionFind>,
  newItems: ClusterNewInput[],
  recentItems: ClusterExistingInput[]
): Cluster[] {
  const groups = new Map<UfKey, Cluster>();
  for (const item of newItems) {
    const root = uf.find(`n:${item.i}`);
    const group = groups.get(root) ?? { new: [], existing: [] };
    group.new.push(item.i);
    groups.set(root, group);
  }
  for (const item of recentItems) {
    const key = `e:${item.id}`;
    const root = uf.find(key);
    const group = groups.get(root);
    if (!group) continue;
    group.existing.push(item.id);
  }
  return [...groups.values()].filter(
    (cluster) => cluster.new.length + cluster.existing.length >= 2
  );
}

const ARTICLE_ID_PATTERNS: readonly { host: RegExp; id: RegExp }[] = [
  { host: /(?:^|\.)vnexpress\.net$/i, id: /-(\d{6,})(?:-tong-thuat)?\.html$/i },
];

export function articleId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  for (const { host, id } of ARTICLE_ID_PATTERNS) {
    const match = host.test(parsed.hostname) ? id.exec(parsed.pathname) : null;
    if (match) return `${parsed.hostname.replace(/^www\./, "")}:${match[1]}`;
  }
  return null;
}

interface TitlePassHeadline {
  title: string;
  url: string;
}

export function clusterByTitleSimilarity(
  newItems: (TitlePassHeadline & { i: number })[],
  recentItems: (TitlePassHeadline & { id: string })[]
): Cluster[] {
  if (newItems.length === 0) return [];
  const uf = unionFind();
  for (const item of newItems) uf.ensure(`n:${item.i}`);
  for (const item of recentItems) uf.ensure(`e:${item.id}`);
  const keyed = <T extends TitlePassHeadline>(items: T[]) =>
    items.map((item) => ({ ...item, article: articleId(item.url) }));
  const fresh = keyed(newItems);
  const recent = keyed(recentItems);
  const sameStory = (
    a: { title: string; article: string | null },
    b: { title: string; article: string | null }
  ) =>
    (a.article !== null && a.article === b.article) ||
    isTitleNearDuplicate(a.title, b.title);

  for (let i = 0; i < fresh.length; i++) {
    for (let j = i + 1; j < fresh.length; j++) {
      if (sameStory(fresh[i], fresh[j])) {
        uf.union(`n:${fresh[i].i}`, `n:${fresh[j].i}`);
      }
    }
    for (const existing of recent) {
      if (sameStory(fresh[i], existing)) {
        uf.union(`n:${fresh[i].i}`, `e:${existing.id}`);
      }
    }
  }
  return emitClusters(uf, newItems, recentItems);
}

const OFFICIAL_REWRITE_WINDOW_SEC = 36 * 60 * 60;

const LATER_DEVELOPMENT_RE =
  /\b(?:stocks?|shares|investors?|markets?|rollouts?|rolls? out|expands?|expansion|capacity|reviews?|reviewed|hands-on|tested|benchmarks?|analysis|lawsuits?|sues?|sued|bans?|banned|outages?|breach(?:es)?|hack(?:ed|s)?|leak(?:s|ed)?|backlash|criticism|criticized|delays?|delayed|paus(?:es|ed)|halts?|halted|cancels?|cancell?ed|recap|roundup|live blog)\b/i;

/** The headline reports what came after an event, not the event. */
export function isLaterDevelopment(title: string): boolean {
  return LATER_DEVELOPMENT_RE.test(title);
}

const LAUNCH_VERB_RE =
  /\b(?:launch(?:es|ed)|releas(?:es|ed)|unveil(?:s|ed)|introduc(?:es|ed)|debut(?:s|ed)|announc(?:es|ed)|open[- ]sourc(?:es|ed)|ships|shipped|rolls? out|unveiling|launching)\b/i;

export interface OfficialRewriteInput {
  title: string;
  publishedAt: number;
  officialOrgs?: readonly string[];
  aggregator?: boolean;
}

export function isOfficialRewrite(
  official: OfficialRewriteInput,
  other: OfficialRewriteInput
): boolean {
  const orgs = official.officialOrgs;
  if (!orgs?.length || !other.aggregator || other.officialOrgs?.length) {
    return false;
  }
  if (
    Math.abs(official.publishedAt - other.publishedAt) >
    OFFICIAL_REWRITE_WINDOW_SEC
  ) {
    return false;
  }
  if (
    LATER_DEVELOPMENT_RE.test(official.title) ||
    LATER_DEVELOPMENT_RE.test(other.title) ||
    !LAUNCH_VERB_RE.test(other.title)
  ) {
    return false;
  }
  const otherText = ` ${normalizeTitleForDedupe(other.title)} `;
  const contains = (phrase: string) => {
    const normalized = normalizeTitleForDedupe(phrase);
    return normalized.length > 0 && otherText.includes(` ${normalized} `);
  };
  if (!orgs.some(contains)) return false;
  const name = officialHeadlineName(official.title);
  return (
    name !== null &&
    !orgs.some((org) => normalizeTitleForDedupe(org) === name) &&
    contains(name)
  );
}

const LAUNCH_LEAD_RE =
  /^(?:introducing|announcing|meet|say hello to|welcome|launching)\s+/i;

export function officialHeadlineName(title: string): string | null {
  const lead = title.trim().replace(LAUNCH_LEAD_RE, "");
  const words = lead.split(/\s+/);
  for (const entity of extractTitleEntities(lead)) {
    const name = normalizeTitleForDedupe(entity);
    if (!name) continue;
    for (let n = 1; n <= words.length; n++) {
      const head = normalizeTitleForDedupe(words.slice(0, n).join(" "));
      if (head.length > name.length) break;
      if (head !== name) continue;
      const next = words[n];
      const closed = /[:,;.!?]$/.test(words[n - 1]);
      return !next || closed || !/^[A-Z0-9]/.test(next) ? name : null;
    }
  }
  return null;
}

export function clusterOfficialRewrites(
  newItems: readonly (OfficialRewriteInput & { i: number })[],
  recentItems: readonly (OfficialRewriteInput & { id: string })[]
): Cluster[] {
  if (newItems.length === 0) return [];
  const uf = unionFind();
  for (const item of newItems) uf.ensure(`n:${item.i}`);
  for (const item of recentItems) uf.ensure(`e:${item.id}`);
  const matches = (a: OfficialRewriteInput, b: OfficialRewriteInput) =>
    isOfficialRewrite(a, b) || isOfficialRewrite(b, a);

  for (let i = 0; i < newItems.length; i++) {
    for (let j = i + 1; j < newItems.length; j++) {
      if (matches(newItems[i], newItems[j])) {
        uf.union(`n:${newItems[i].i}`, `n:${newItems[j].i}`);
      }
    }
    for (const existing of recentItems) {
      if (matches(newItems[i], existing)) {
        uf.union(`n:${newItems[i].i}`, `e:${existing.id}`);
      }
    }
  }
  return emitClusters(
    uf,
    newItems.map(({ i }) => ({ i, title: "" })),
    recentItems.map(({ id }) => ({ id, title: "" }))
  );
}

export function mergeClusters(groups: Cluster[][]): Cluster[] {
  const newSeen = new Set<number>();
  const existingSeen = new Set<string>();
  for (const list of groups) {
    for (const cluster of list) {
      for (const i of cluster.new) newSeen.add(i);
      for (const id of cluster.existing) existingSeen.add(id);
    }
  }
  if (newSeen.size === 0 && existingSeen.size === 0) return [];

  const uf = unionFind();
  const newItems: ClusterNewInput[] = [...newSeen].map((i) => ({
    i,
    title: "",
  }));
  const recentItems: ClusterExistingInput[] = [...existingSeen].map((id) => ({
    id,
    title: "",
  }));
  for (const item of newItems) uf.ensure(`n:${item.i}`);
  for (const item of recentItems) uf.ensure(`e:${item.id}`);

  for (const list of groups) {
    for (const cluster of list) {
      const members: UfKey[] = [
        ...cluster.new.map((i) => `n:${i}`),
        ...cluster.existing.map((id) => `e:${id}`),
      ];
      for (let i = 1; i < members.length; i++) {
        uf.union(members[0], members[i]);
      }
    }
  }
  return emitClusters(uf, newItems, recentItems);
}

type CanonicalSelection =
  | { type: "existing"; id: string }
  | {
      type: "new";
      index: number;
      demotes?: string;
    };

interface CanonicalPreference {
  officialNew?: ReadonlySet<number>;
  officialExisting?: ReadonlySet<string>;
}

export function selectCanonical(
  cluster: Cluster,
  ranks: Map<number, number>,
  preference: CanonicalPreference = {}
): CanonicalSelection | null {
  const officialExisting = preference.officialExisting ?? new Set<string>();
  const officialNew = preference.officialNew ?? new Set<number>();
  const bestNew = (indices: readonly number[]): number | null => {
    let bestIndex: number | null = null;
    let bestRank = Number.NEGATIVE_INFINITY;
    for (const i of indices) {
      const rank = ranks.get(i);
      if (rank === undefined) continue;
      if (bestIndex === null || rank > bestRank) {
        bestIndex = i;
        bestRank = rank;
      }
    }
    return bestIndex;
  };

  const existing =
    cluster.existing.find((id) => officialExisting.has(id)) ??
    cluster.existing[0];
  if (existing !== undefined && officialExisting.has(existing)) {
    return { type: "existing", id: existing };
  }
  const official = bestNew(cluster.new.filter((i) => officialNew.has(i)));
  if (official !== null) {
    return existing === undefined
      ? { type: "new", index: official }
      : { type: "new", index: official, demotes: existing };
  }
  if (existing !== undefined) return { type: "existing", id: existing };
  const best = bestNew(cluster.new);
  return best === null ? null : { type: "new", index: best };
}

export function unionSources(
  base: FetchedItemSource[],
  incoming: FetchedItemSource[],
  cap: number,
  ownUrl?: string
): FetchedItemSource[] {
  const key = (url: string) => canonicalizeMediaUrl(url) ?? url;
  const seenUrls = new Set<string>(ownUrl ? [key(ownUrl)] : []);
  const deduped: FetchedItemSource[] = [];

  for (const source of [...base, ...incoming]) {
    if (source.url) {
      const url = key(source.url);
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
    }
    deduped.push(source);
  }

  const isOfficial = (source: FetchedItemSource) =>
    source.kind === "source" &&
    officialSourceFor(source.author ?? "", source.url) !== undefined;
  return [
    ...deduped.filter(isOfficial),
    ...deduped.filter((source) => !isOfficial(source)),
  ].slice(0, cap);
}

export interface MergeCandidate {
  i: number;
  id: string;
  url: string;
  sourceId: string;
  sources?: FetchedItemSource[];
  topics?: string[];
  points: number;
  comments: number;
  rank: number;
  belowBar?: boolean;
  imageUrl?: string | null;
  mediaManifest?: MediaManifest | null;
  official?: boolean;
  headline?: OfficialRewriteInput;
}

export interface ExistingCandidate {
  points: number;
  comments: number;
  imageUrl?: string | null;
  mediaManifest?: MediaManifest | null;
  sourceId?: string;
  url?: string;
  topics?: string[];
  official?: boolean;
  headline?: OfficialRewriteInput;
}

export interface MergePlanEntry {
  duplicateOf: string;
}

export interface CanonicalUpdate {
  isExisting: boolean;
  extraSources: FetchedItemSource[];
  extraTopics: string[];
  maxPoints: number;
  maxComments: number;
  members?: RankMember[];
  extraMedia?: MediaAsset[];
  extraImageUrls?: string[];
}

export interface MergePlan {
  merged: Map<string, MergePlanEntry>;
  canonicalUpdates: Map<string, CanonicalUpdate>;
  demoted: Map<string, string>;
}

export function buildMergePlan(
  clusters: Cluster[],
  candidates: MergeCandidate[],
  existingById: Map<string, ExistingCandidate>,
  sourceCap: number,
  topicCap = sourceCap
): MergePlan {
  const byIndex = new Map(candidates.map((c) => [c.i, c]));
  const ranks = new Map(
    candidates.filter((c) => !c.belowBar).map((c) => [c.i, c.rank])
  );

  const merged = new Map<string, MergePlanEntry>();
  const canonicalUpdates = new Map<string, CanonicalUpdate>();
  const demoted = new Map<string, string>();
  const officialExisting = new Set(
    [...existingById].filter(([, e]) => e.official).map(([id]) => id)
  );

  for (const cluster of clusters) {
    const canonical = selectCanonical(cluster, ranks, {
      officialNew: officialTakeovers(cluster, byIndex, ranks, existingById),
      officialExisting,
    });
    if (!canonical) continue;

    const canonicalId =
      canonical.type === "existing"
        ? canonical.id
        : (byIndex.get(canonical.index)?.id ?? null);
    if (!canonicalId) continue;

    let maxPoints =
      canonical.type === "existing"
        ? (existingById.get(canonical.id)?.points ?? 0)
        : 0;
    let maxComments =
      canonical.type === "existing"
        ? (existingById.get(canonical.id)?.comments ?? 0)
        : 0;
    const extraSources: FetchedItemSource[] = [];
    const extraTopics: string[] = [];
    const members: RankMember[] = [];
    const extraMedia: MediaAsset[] = [];
    const extraImageUrls: string[] = [];
    const canonicalUrl =
      canonical.type === "existing"
        ? existingById.get(canonical.id)?.url
        : byIndex.get(canonical.index)?.url;
    const absorbedExistingId =
      canonical.type === "existing" ? canonical.id : canonical.demotes;
    if (absorbedExistingId !== undefined) {
      const existing = existingById.get(absorbedExistingId);
      if (existing?.mediaManifest?.assets.length) {
        extraMedia.push(...existing.mediaManifest.assets);
      }
      if (existing?.imageUrl && !existing.mediaManifest?.assets.length) {
        extraImageUrls.push(existing.imageUrl);
      }
    }
    if (canonical.type === "new" && canonical.demotes !== undefined) {
      const existing = existingById.get(canonical.demotes);
      const sourceId = existing?.sourceId ?? "unknown";
      demoted.set(canonical.demotes, canonicalId);
      if (existing && hasReaderEngagement(sourceId)) {
        maxPoints = Math.max(maxPoints, existing.points);
        maxComments = Math.max(maxComments, existing.comments);
      }
      members.push({
        sourceId,
        points: existing?.points ?? 0,
        comments: existing?.comments ?? 0,
        url: existing?.url,
      });
      if (existing?.url) {
        extraSources.push({
          kind: "source",
          url: existing.url,
          author: sourceId,
        });
      }
      extraTopics.push(...(existing?.topics ?? []));
    }

    for (const i of cluster.new) {
      const candidate = byIndex.get(i);
      if (!candidate) continue;

      const isCanonicalItself =
        canonical.type === "new" && canonical.index === i;
      if (isCanonicalItself || hasReaderEngagement(candidate.sourceId)) {
        maxPoints = Math.max(maxPoints, candidate.points);
        maxComments = Math.max(maxComments, candidate.comments);
      }
      if (isCanonicalItself) {
        extraTopics.push(...(candidate.topics ?? []));
        continue;
      }

      members.push({
        sourceId: candidate.sourceId,
        points: candidate.points,
        comments: candidate.comments,
        url: candidate.url,
      });
      merged.set(candidate.id, { duplicateOf: canonicalId });
      extraSources.push(...(candidate.sources ?? []));
      extraSources.push({
        kind: "source",
        url: candidate.url,
        author: candidate.sourceId,
      });
      extraTopics.push(...(candidate.topics ?? []));
      if (candidate.mediaManifest?.assets.length) {
        extraMedia.push(...candidate.mediaManifest.assets);
      }
      if (candidate.imageUrl) extraImageUrls.push(candidate.imageUrl);
    }

    if (
      extraSources.length === 0 &&
      extraMedia.length === 0 &&
      extraImageUrls.length === 0 &&
      canonical.type === "existing"
    ) {
      continue;
    }

    const existingUpdate = canonicalUpdates.get(canonicalId);
    canonicalUpdates.set(canonicalId, {
      isExisting: canonical.type === "existing",
      extraSources: unionSources(
        existingUpdate?.extraSources ?? [],
        extraSources,
        sourceCap
      ),
      extraTopics: unionTopics(
        existingUpdate?.extraTopics ?? [],
        extraTopics,
        topicCap
      ),
      maxPoints: Math.max(existingUpdate?.maxPoints ?? 0, maxPoints),
      maxComments: Math.max(existingUpdate?.maxComments ?? 0, maxComments),
      members: [...(existingUpdate?.members ?? []), ...members],
      ...(extraMedia.length || existingUpdate?.extraMedia?.length
        ? {
            extraMedia: buildMediaManifest(
              [...(existingUpdate?.extraMedia ?? []), ...extraMedia],
              { articleUrls: [canonicalUrl] }
            ).assets,
          }
        : {}),
      ...(extraImageUrls.length || existingUpdate?.extraImageUrls?.length
        ? {
            extraImageUrls: [
              ...new Set([
                ...(existingUpdate?.extraImageUrls ?? []),
                ...extraImageUrls,
              ]),
            ],
          }
        : {}),
    });
  }

  return { merged, canonicalUpdates, demoted };
}

function officialTakeovers(
  cluster: Cluster,
  byIndex: ReadonlyMap<number, MergeCandidate>,
  ranks: Map<number, number>,
  existingById: ReadonlyMap<string, ExistingCandidate>
): Set<number> {
  const officialNew = cluster.new.filter((i) => byIndex.get(i)?.official);
  if (officialNew.length === 0) return new Set();
  const others = cluster.new.filter((i) => !officialNew.includes(i));
  const existingId = cluster.existing[0];
  let target: OfficialRewriteInput | undefined;
  if (existingId !== undefined) {
    target = existingById.get(existingId)?.headline;
  } else {
    const best = selectCanonical({ new: others, existing: [] }, ranks);
    if (best?.type !== "new") return new Set(officialNew);
    target = byIndex.get(best.index)?.headline;
  }
  return new Set(
    officialNew.filter((i) => {
      const headline = byIndex.get(i)?.headline;
      return (
        headline !== undefined &&
        target !== undefined &&
        isOfficialRewrite(headline, target)
      );
    })
  );
}

export interface DemotedCanonicalDetail {
  url: string;
  sources: FetchedItemSource[];
  members: (RankMember & { id: string })[];
}

export function foldDemotedCanonicals(
  plan: MergePlan,
  details: ReadonlyMap<string, DemotedCanonicalDetail>,
  sourceCap: number
): MergePlan {
  const canonicalUpdates = new Map(plan.canonicalUpdates);
  for (const [demotedId, canonicalId] of plan.demoted) {
    const detail = details.get(demotedId);
    const update = canonicalUpdates.get(canonicalId);
    if (!detail || !update) continue;
    const own = update.extraSources.filter((src) => src.url === detail.url);
    const rest = update.extraSources.filter((src) => src.url !== detail.url);
    let { maxPoints, maxComments } = update;
    const members = detail.members.filter((m) => m.id !== canonicalId);
    for (const m of members) {
      if (!hasReaderEngagement(m.sourceId)) continue;
      maxPoints = Math.max(maxPoints, m.points);
      maxComments = Math.max(maxComments, m.comments);
    }
    canonicalUpdates.set(canonicalId, {
      ...update,
      extraSources: unionSources([...own, ...detail.sources], rest, sourceCap),
      maxPoints,
      maxComments,
      members: [
        ...(update.members ?? []),
        ...members.map(({ sourceId, points, comments, url }) => ({
          sourceId,
          points,
          comments,
          url,
        })),
      ],
    });
  }
  return { ...plan, canonicalUpdates };
}
