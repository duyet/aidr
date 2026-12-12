import {
  articleId,
  evidenceTokens,
  foldDiacritics,
  significantTitleTokens,
} from "../dedupe.js";
import { translationDraftIssues } from "../translation-draft-check.js";
import type { KnowledgeRule } from "../translation-knowledge.js";
import type { TranslationText } from "../translation-review.js";
import {
  extractProtectedTerms,
  hasSourceChrome,
} from "../translation-terms.js";

const MIN_SUMMARY_CHARS = 80;

const EVENT_TITLE_JACCARD = 0.2;

const EVENT_MIN_SHARED_NAMES = 2;

const EVENT_MIN_SHARED_TOKENS = 3;

type GateReason = "chrome" | "short" | "missing" | "draft" | "qa";

export type Postability =
  | { ok: true }
  | { ok: false; reason: GateReason; issues?: string[] };

export function postability(story: {
  title: string;
  summary: string | null | undefined;
}): Postability {
  const summary = story.summary?.replace(/\s+/g, " ").trim() ?? "";
  if (!summary) return { ok: false, reason: "missing" };
  if (hasSourceChrome(summary)) return { ok: false, reason: "chrome" };
  if (summary.length < MIN_SUMMARY_CHARS) return { ok: false, reason: "short" };
  return { ok: true };
}

interface TranslationGate {
  source: TranslationText;
  candidate: TranslationText;
  qaRejected: boolean;
}

export function translationPostability(
  gate: TranslationGate,
  rules: KnowledgeRule[]
): Postability {
  if (gate.qaRejected) return { ok: false, reason: "qa" };
  const issues = translationDraftIssues(
    gate.source,
    gate.candidate,
    rules,
    !gate.source.summary && !gate.candidate.summary
  );
  return issues.length > 0
    ? { ok: false, reason: "draft", issues }
    : { ok: true };
}

const KNOWN_ORGS = new Set([
  "amazon",
  "amd",
  "anthropic",
  "apple",
  "arm",
  "bytedance",
  "cerebras",
  "cloudflare",
  "cohere",
  "coreweave",
  "databricks",
  "deepmind",
  "deepseek",
  "google",
  "huawei",
  "intel",
  "meta",
  "microsoft",
  "mistral",
  "moonshot",
  "nvidia",
  "openai",
  "oracle",
  "perplexity",
  "qualcomm",
  "samsung",
  "sequoia",
  "stability",
  "tencent",
  "tesla",
  "tsmc",
  "xai",
]);

const GENERIC_ENTITIES = new Set([
  "ai",
  "api",
  "ceo",
  "cpu",
  "eu",
  "gpu",
  "llm",
  "ml",
  "sdk",
  "uk",
  "us",
]);

interface EventSource {
  url: string | null;
  sourceLang: string | null;
  englishTitle: string | null;
}

export interface TitleKey {
  title: string;
  vietnamese: boolean;
  entities: readonly string[];
  nameText: string;
  wordStarts: ReadonlyMap<string, readonly number[]>;
}

interface EventKey extends TitleKey {
  article: string | null;
  english: TitleKey | null;
}

const WORD = /[\p{L}\p{N}]+/gu;
const LEADING_WORD = /^[\p{L}\p{N}]+/u;
const WORD_CHAR_AT = /[\p{L}\p{N}]/uy;

function vietnameseNames(title: string): string[] {
  return title
    .split(/(?<=[.!?:;])\s+/)
    .flatMap((sentence) => (sentence.match(WORD) ?? []).slice(1))
    .filter((word) => /^\p{Lu}/u.test(word));
}

function titleKey(rawTitle: string, vietnamese: boolean): TitleKey {
  const title = rawTitle.normalize("NFC");
  const nameText = vietnamese
    ? title.toLowerCase()
    : foldDiacritics(title.toLowerCase());
  const wordStarts = new Map<string, number[]>();
  for (const match of nameText.matchAll(WORD)) {
    const starts = wordStarts.get(match[0]);
    if (starts) starts.push(match.index);
    else wordStarts.set(match[0], [match.index]);
  }
  const entities = new Set<string>();
  const names = vietnamese
    ? vietnameseNames(title)
    : extractProtectedTerms({ title: foldDiacritics(title), summary: "" })
        .names;
  for (const name of names) {
    entities.add(name.replace(/['’]s$/i, "").toLowerCase());
  }
  for (const word of wordStarts.keys()) {
    if (KNOWN_ORGS.has(word)) entities.add(word);
  }
  for (const generic of GENERIC_ENTITIES) entities.delete(generic);
  return { title, vietnamese, entities: [...entities], nameText, wordStarts };
}

export function eventKey(rawTitle: string, source: EventSource): EventKey {
  const vietnamese = source.sourceLang === "vi";
  const key = titleKey(rawTitle, vietnamese);
  const englishTitle = source.englishTitle?.trim();
  return {
    ...key,
    article: source.url ? articleId(source.url) : null,
    english: !vietnamese
      ? key
      : englishTitle
        ? titleKey(englishTitle, false)
        : null,
  };
}

function mentions(key: TitleKey, entity: string): boolean {
  const name = key.vietnamese ? entity : foldDiacritics(entity);
  const first = LEADING_WORD.exec(name)?.[0];
  if (!first) return false;
  return (key.wordStarts.get(first) ?? []).some((start) => {
    if (!key.nameText.startsWith(name, start)) return false;
    WORD_CHAR_AT.lastIndex = start + name.length;
    return !WORD_CHAR_AT.test(key.nameText);
  });
}

function crossLanguageTokens(title: string): Set<string> {
  const tokens = significantTitleTokens(title);
  for (const generic of GENERIC_ENTITIES) tokens.delete(generic);
  return tokens;
}

function similarTitles(
  a: TitleKey,
  b: TitleKey,
  names: ReadonlySet<string>,
  words: (title: string) => Set<string>
): boolean {
  let sharedNames = 0;
  for (const name of names) {
    if (mentions(a, name) && mentions(b, name)) sharedNames++;
  }
  if (sharedNames < EVENT_MIN_SHARED_NAMES) return false;
  const ta = words(a.title);
  const tb = words(b.title);
  let shared = 0;
  for (const token of ta) if (tb.has(token)) shared++;
  if (shared < EVENT_MIN_SHARED_TOKENS) return false;
  return shared / (ta.size + tb.size - shared) >= EVENT_TITLE_JACCARD;
}

export function sameEvent(a: EventKey, b: EventKey): boolean {
  if (a.article !== null && a.article === b.article) return true;
  if (a.vietnamese === b.vietnamese) {
    return similarTitles(
      a,
      b,
      new Set([...a.entities, ...b.entities]),
      a.vietnamese ? evidenceTokens : significantTitleTokens
    );
  }
  const [x, y] = a.english && b.english ? [a.english, b.english] : [a, b];
  return similarTitles(
    x,
    y,
    new Set([...a.entities, ...b.entities, ...x.entities, ...y.entities]),
    crossLanguageTokens
  );
}

type PostedKind = "digest" | "trending";

export interface PostedEvent {
  channelGroup: string;
  itemId: string;
  canonicalId: string;
  eventKey: EventKey;
  postedAt: number;
  kind: PostedKind;
}

interface TrendingCandidate {
  itemId: string;
  canonicalId: string;
  eventKey: EventKey;
}

type DedupReason = "canonical" | "event";

export function dedupReason(
  candidate: TrendingCandidate,
  posted: readonly PostedEvent[]
): DedupReason | null {
  if (posted.some((p) => p.canonicalId === candidate.canonicalId)) {
    return "canonical";
  }
  if (posted.some((p) => sameEvent(candidate.eventKey, p.eventKey))) {
    return "event";
  }
  return null;
}

type SuppressionReason = `dedup:${DedupReason}` | `gate:${GateReason}`;

export type SuppressionCounts = Partial<Record<SuppressionReason, number>>;

export function countSuppression(
  counts: SuppressionCounts,
  reason: SuppressionReason
): void {
  counts[reason] = (counts[reason] ?? 0) + 1;
}
