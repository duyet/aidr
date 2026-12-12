import {
  INTEREST_IDS,
  type InterestId,
  KEEP_TOP,
  matchesInterest,
  type TopicChoice,
} from "./interests";
import type { DayGroup, FeedItem, Lang } from "./types";

/**
 * What a reader's actions say about their taste, kept on the device and never
 * sent (plans/personalization-2026-12.md). The iPhone has the same rules in
 * Taste.swift. Both run fixtures/taste-cases.json.
 */

/** "t:chips" a topic, "g:nvidia" a tag, "s:techmeme" a source. */
export type TasteKey = string;

/** `v` is the weight on `day` (days since the epoch, UTC). It fades on read. */
export interface TasteWeight {
  v: number;
  day: number;
}

export interface TasteProfile {
  version: 1;
  weights: Record<TasteKey, TasteWeight>;
  /** Story ids the reader hid, newest first. */
  hidden: string[];
  /** The day the reader last finished the taste test. */
  interviewedDay: number | null;
}

export type TasteSignal =
  | "like"
  | "unlike"
  | "hide"
  | "unhide"
  | "less"
  | "open"
  | "read";

export const TASTE = {
  delta: {
    like: 3,
    unlike: -3,
    hide: -2,
    unhide: 2,
    less: -4,
    open: 1,
    read: 0.5,
  },
  /** The part of a delta each kind of key takes. */
  share: { t: 1, g: 0.5, s: 0.1 },
  halfLifeDays: 30,
  clamp: 8,
  /** The affinity, either way, at which a story changes tier. */
  threshold: 2.5,
  /** In the run of "more" stories, every such slot goes to a neutral one. */
  exploreEvery: 5,
  maxKeys: 200,
  maxHidden: 500,
  deck: { size: 8, min: 6, perSource: 2, smallDay: 12 },
} as const;

export const EMPTY_TASTE: TasteProfile = {
  version: 1,
  weights: {},
  hidden: [],
  interviewedDay: null,
};

export type Tier = "more" | "neutral" | "less";

export type Reason =
  /** One of the first stories of the day, the same for every reader. */
  | { kind: "top" }
  | { kind: "picked"; topic: InterestId }
  | { kind: "learned"; key: TasteKey; tier: "more" | "less" }
  /** A neutral story placed among the "more" ones. */
  | { kind: "explore" }
  | { kind: "rank" };

export interface Placed {
  item: FeedItem;
  reason: Reason;
}

type Matchable = Pick<
  FeedItem,
  "title" | "category" | "tags" | "url" | "source_id"
>;

const DAY_MS = 86_400_000;

export function tasteDay(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** A stored profile, or an empty one when the value is not a profile. */
export function parseTaste(value: unknown): TasteProfile {
  if (!value || typeof value !== "object") return EMPTY_TASTE;
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1) return EMPTY_TASTE;
  const weights: Record<TasteKey, TasteWeight> = {};
  if (raw.weights && typeof raw.weights === "object") {
    for (const [key, entry] of Object.entries(raw.weights)) {
      const w = entry as Partial<TasteWeight> | null;
      if (/^[tgs]:./.test(key) && w && finite(w.v) && finite(w.day)) {
        weights[key] = { v: w.v, day: w.day };
      }
    }
  }
  const hidden = Array.isArray(raw.hidden)
    ? raw.hidden.filter((id): id is string => typeof id === "string")
    : [];
  return {
    version: 1,
    weights: prune(weights, 0),
    hidden: hidden.slice(0, TASTE.maxHidden),
    interviewedDay: finite(raw.interviewedDay) ? raw.interviewedDay : null,
  };
}

function topicsOf(item: Matchable): InterestId[] {
  return INTEREST_IDS.filter((id) => matchesInterest(item, id));
}

/** The keys a story teaches, each with the part of a delta it takes. */
export function tasteKeys(item: Matchable): [key: TasteKey, share: number][] {
  const tags = [...new Set(item.tags.map((tag) => tag.toLowerCase()))];
  return [
    ...topicsOf(item).map((id): [string, number] => [`t:${id}`, TASTE.share.t]),
    ...tags.map((tag): [string, number] => [`g:${tag}`, TASTE.share.g]),
    ...(item.source_id
      ? [[`s:${item.source_id}`, TASTE.share.s] as [string, number]]
      : []),
  ];
}

/** A weight as it stands on `day`: half as strong every 30 days. */
export function weightOn(weight: TasteWeight | undefined, day: number): number {
  if (!weight) return 0;
  const age = Math.max(0, day - weight.day);
  return weight.v * 0.5 ** (age / TASTE.halfLifeDays);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Keeps the strongest keys as they stand on `day`. */
function prune(
  weights: Record<TasteKey, TasteWeight>,
  day: number
): Record<TasteKey, TasteWeight> {
  const entries = Object.entries(weights);
  if (entries.length <= TASTE.maxKeys) return weights;
  const strength = ([key, w]: [string, TasteWeight]) =>
    [Math.abs(weightOn(w, day)), key] as const;
  entries.sort((a, b) => {
    const [sa, ka] = strength(a);
    const [sb, kb] = strength(b);
    return sb - sa || (ka < kb ? -1 : 1);
  });
  return Object.fromEntries(entries.slice(0, TASTE.maxKeys));
}

function bump(
  weights: Record<TasteKey, TasteWeight>,
  item: Matchable,
  delta: number,
  day: number
): Record<TasteKey, TasteWeight> {
  const next = { ...weights };
  for (const [key, share] of tasteKeys(item)) {
    const v = weightOn(next[key], day) + delta * share;
    next[key] = {
      v: round(Math.max(-TASTE.clamp, Math.min(TASTE.clamp, v))),
      day,
    };
  }
  return prune(next, day);
}

/** The profile after one action on one story. */
export function applySignal(
  profile: TasteProfile,
  item: Matchable & Pick<FeedItem, "id">,
  signal: TasteSignal,
  day: number
): TasteProfile {
  const others = profile.hidden.filter((id) => id !== item.id);
  const hidden =
    signal === "hide"
      ? [item.id, ...others].slice(0, TASTE.maxHidden)
      : signal === "unhide"
        ? others
        : profile.hidden;
  return {
    ...profile,
    weights: bump(profile.weights, item, TASTE.delta[signal], day),
    hidden,
  };
}

export interface Affinity {
  /** The strongest liking plus the strongest dislike among the story's keys. */
  value: number;
  /** The key behind the liking, and the one behind the dislike. */
  up: TasteKey | null;
  down: TasteKey | null;
}

export function affinity(
  profile: TasteProfile,
  item: Matchable,
  day: number
): Affinity {
  let best = 0;
  let worst = 0;
  let up: TasteKey | null = null;
  let down: TasteKey | null = null;
  for (const [key] of tasteKeys(item)) {
    const v = weightOn(profile.weights[key], day);
    if (v > best) {
      best = v;
      up = key;
    } else if (v < worst) {
      worst = v;
      down = key;
    }
  }
  return { value: best + worst, up, down };
}

/** Where a story goes after the top of the day, and why. A learned "less"
 * beats a followed topic: it is narrower and newer. */
export function tierOf(
  item: Matchable,
  choice: TopicChoice,
  profile: TasteProfile,
  day: number
): { tier: Tier; reason: Reason } {
  const { value, up, down } = affinity(profile, item, day);
  if (down && value <= -TASTE.threshold) {
    return {
      tier: "less",
      reason: { kind: "learned", key: down, tier: "less" },
    };
  }
  const topic = choice.interests.find((id) => matchesInterest(item, id));
  if (topic) return { tier: "more", reason: { kind: "picked", topic } };
  if (up && value >= TASTE.threshold) {
    return { tier: "more", reason: { kind: "learned", key: up, tier: "more" } };
  }
  return { tier: "neutral", reason: { kind: "rank" } };
}

/**
 * One day's stories as this reader sees them. Hidden stories are left out.
 * The first KEEP_TOP stay. Then the "more" stories with every fifth slot
 * given to a neutral one, then the other neutral ones, then "less", each in
 * published order. "Only my topics" keeps the followed topics and nothing
 * else. What was learned never removes a story.
 */
export function arrangeDay(
  items: readonly FeedItem[],
  choice: TopicChoice,
  profile: TasteProfile,
  day: number
): Placed[] {
  const hidden = new Set(profile.hidden);
  const shown = items.filter((item) => !hidden.has(item.id));
  if (choice.onlyMyTopics && choice.interests.length > 0) {
    return shown.flatMap((item) => {
      const topic = choice.interests.find((id) => matchesInterest(item, id));
      return topic
        ? [{ item, reason: { kind: "picked", topic } as Reason }]
        : [];
    });
  }
  const out: Placed[] = shown
    .slice(0, KEEP_TOP)
    .map((item) => ({ item, reason: { kind: "top" } }));
  const tiers: Record<Tier, Placed[]> = { more: [], neutral: [], less: [] };
  for (const item of shown.slice(KEEP_TOP)) {
    const { tier, reason } = tierOf(item, choice, profile, day);
    tiers[tier].push({ item, reason });
  }
  let explored = 0;
  let slot = 0;
  for (const placed of tiers.more) {
    slot += 1;
    if (slot % TASTE.exploreEvery === 0 && explored < tiers.neutral.length) {
      out.push({
        item: tiers.neutral[explored].item,
        reason: { kind: "explore" },
      });
      explored += 1;
      slot += 1;
    }
    out.push(placed);
  }
  return [...out, ...tiers.neutral.slice(explored), ...tiers.less];
}

function categoryCounts(items: FeedItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { category } of items) {
    if (category) counts[category] = (counts[category] ?? 0) + 1;
  }
  return counts;
}

/** True when nothing about this reader changes a day's list. */
function untouched(choice: TopicChoice, profile: TasteProfile): boolean {
  return (
    choice.interests.length === 0 &&
    profile.hidden.length === 0 &&
    Object.keys(profile.weights).length === 0
  );
}

export interface PlacedDays {
  days: DayGroup[];
  /** Why each story is where it is, by story id. */
  reasons: ReadonlyMap<string, Reason>;
}

/** The days as this reader sees them (`arrangeDay` for each), with the
 * reason for each story's place. */
export function placeDays(
  days: DayGroup[],
  choice: TopicChoice,
  profile: TasteProfile,
  day: number
): PlacedDays {
  const reasons = new Map<string, Reason>();
  const filtering = choice.onlyMyTopics && choice.interests.length > 0;
  const out = days.map((group) => {
    const placed = arrangeDay(group.items, choice, profile, day);
    for (const { item, reason } of placed) reasons.set(item.id, reason);
    const items = placed.map(({ item }) => item);
    // Rank-change marks compare published order, not this reader's.
    const rankedIds = group.items.map((item) => item.id);
    return filtering
      ? {
          ...group,
          items,
          rankedIds,
          categoryCounts: categoryCounts(items),
          totalItems: undefined,
        }
      : { ...group, items, rankedIds };
  });
  if (untouched(choice, profile)) return { days, reasons };
  return {
    days: filtering ? out.filter((group) => group.items.length > 0) : out,
    reasons,
  };
}

export function orderDays(
  days: DayGroup[],
  choice: TopicChoice,
  profile: TasteProfile,
  day: number
): DayGroup[] {
  return placeDays(days, choice, profile, day).days;
}

/** True when the card can be read in `lang`. One language never stands in
 * for the other. */
function readable(item: FeedItem, lang: Lang): boolean {
  return lang === "vi"
    ? Boolean(item.title_vi && item.summary_vi)
    : item.source_lang !== "vi" && Boolean(item.summary);
}

/**
 * The stories of the taste test: today's, across as many topics as the day
 * has, largest topic first, at most two from one source. Empty when the day
 * cannot fill six cards in the reader's language.
 */
export function interviewDeck(
  days: readonly DayGroup[],
  lang: Lang,
  size: number = TASTE.deck.size
): FeedItem[] {
  const today = days[0]?.items ?? [];
  const pool = (
    today.length < TASTE.deck.smallDay
      ? [...today, ...(days[1]?.items ?? [])]
      : today
  ).filter((item) => readable(item, lang));
  const topics = new Map(pool.map((item) => [item.id, topicsOf(item)]));
  const volume = new Map<InterestId, number>();
  for (const ids of topics.values()) {
    for (const id of ids) volume.set(id, (volume.get(id) ?? 0) + 1);
  }
  const order = INTEREST_IDS.filter((id) => volume.has(id)).sort(
    (a, b) => (volume.get(b) ?? 0) - (volume.get(a) ?? 0)
  );
  const deck: FeedItem[] = [];
  const perSource = new Map<string, number>();
  let grew = true;
  while (grew && deck.length < size) {
    grew = false;
    for (const topic of order) {
      if (deck.length >= size) break;
      const next = pool.find(
        (item) =>
          !deck.includes(item) &&
          (topics.get(item.id) ?? []).includes(topic) &&
          (perSource.get(item.source_id) ?? 0) < TASTE.deck.perSource
      );
      if (!next) continue;
      deck.push(next);
      perSource.set(next.source_id, (perSource.get(next.source_id) ?? 0) + 1);
      grew = true;
    }
  }
  return deck.length >= TASTE.deck.min ? deck : [];
}

export type InterviewAnswer = "like" | "hide" | "skip";

export interface InterviewCard {
  item: FeedItem;
  answer: InterviewAnswer;
}

export interface InterviewRead {
  /** Topics with more likes than hides. */
  more: InterestId[];
  /** Topics with hides and no like. */
  less: InterestId[];
}

/** What the answers say, by topic, in the table's order. */
export function interviewRead(cards: readonly InterviewCard[]): InterviewRead {
  const likes = new Map<InterestId, number>();
  const hides = new Map<InterestId, number>();
  for (const { item, answer } of cards) {
    if (answer === "skip") continue;
    const tally = answer === "like" ? likes : hides;
    for (const id of topicsOf(item)) tally.set(id, (tally.get(id) ?? 0) + 1);
  }
  return {
    more: INTEREST_IDS.filter(
      (id) => (likes.get(id) ?? 0) > (hides.get(id) ?? 0)
    ),
    less: INTEREST_IDS.filter((id) => hides.has(id) && !likes.has(id)),
  };
}

/**
 * Saves a finished taste test. `kept` is the read after the reader edited
 * it. Kept "more" topics are followed, added to the reader's own. Each card
 * teaches its tags and source. A topic the reader took out of the read is
 * forgotten, and a kept "less" topic is pushed past the threshold. A hide
 * here teaches, and the story stays in the feed.
 */
export function applyInterview(
  profile: TasteProfile,
  choice: TopicChoice,
  cards: readonly InterviewCard[],
  kept: InterviewRead,
  day: number
): { profile: TasteProfile; interests: InterestId[] } {
  let weights = profile.weights;
  for (const { item, answer } of cards) {
    if (answer === "skip") continue;
    weights = bump(weights, item, TASTE.delta[answer], day);
  }
  weights = { ...weights };
  const read = interviewRead(cards);
  for (const id of [...read.more, ...read.less]) {
    if (!kept.more.includes(id) && !kept.less.includes(id)) {
      delete weights[`t:${id}`];
    }
  }
  for (const id of kept.less) {
    const key = `t:${id}`;
    if (weightOn(weights[key], day) > -TASTE.threshold) {
      weights[key] = { v: TASTE.delta.less, day };
    }
  }
  const follow = new Set<InterestId>([...choice.interests, ...kept.more]);
  return {
    profile: { ...profile, weights, interviewedDay: day },
    interests: INTEREST_IDS.filter((id) => follow.has(id)),
  };
}
