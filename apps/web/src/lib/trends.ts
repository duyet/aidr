export type TrendKind = "topic" | "model" | "category";

export interface TrendSeries {
  name: string;
  kind: TrendKind;
  counts: number[];
}

export interface SystemTrends {
  days: string[];
  series: TrendSeries[];
}

export interface TrendRow {
  day: string;
  name: string;
  count: number;
}

export const TREND_DAYS = 28;
export const COMPARE_WINDOW_DAYS = 7;
export const MAX_TOPICS = 48;
export const MAX_MODELS = 24;
export const MAX_TRACKED = 6;
export const MIN_CURRENT_MENTIONS = 3;

const MODEL_FAMILIES = [
  "gpt",
  "o",
  "claude",
  "opus",
  "sonnet",
  "haiku",
  "gemini",
  "gemma",
  "grok",
  "llama",
  "qwen",
  "deepseek",
  "mistral",
  "glm",
  "kimi",
  "minimax",
  "nemotron",
  "phi",
] as const;
const MODEL_PATTERN = new RegExp(
  `^(?:${MODEL_FAMILIES.join("|")})(?:-[a-z]+)*-?\\d`
);

export function isModelName(name: string): boolean {
  return MODEL_PATTERN.test(name);
}

export function canonicalTrendName(raw: string): string {
  const name = raw.trim().toLowerCase();
  return name.replace(/^(?:claude|anthropic)-(?=(?:opus|sonnet|haiku)-)/, "");
}

export function dayRange(today: string, count: number): string[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) =>
    new Date(end - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10)
  );
}

function denseSeries(
  rows: TrendRow[],
  days: string[],
  kind: (name: string) => TrendKind,
  rename: (name: string) => string
): TrendSeries[] {
  const index = new Map(days.map((d, i) => [d, i]));
  const byName = new Map<string, TrendSeries>();
  for (const row of rows) {
    const at = index.get(row.day);
    if (at === undefined || !row.name) continue;
    const name = rename(row.name);
    let series = byName.get(name);
    if (!series) {
      series = { name, kind: kind(name), counts: days.map(() => 0) };
      byName.set(name, series);
    }
    series.counts[at] += Number(row.count) || 0;
  }
  return [...byName.values()];
}

const total = (s: TrendSeries) => s.counts.reduce((a, b) => a + b, 0);

function topByTotal(series: TrendSeries[], limit: number): TrendSeries[] {
  return [...series]
    .sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function buildTrends(
  topicRows: TrendRow[],
  categoryRows: TrendRow[],
  today: string,
  dayCount = TREND_DAYS
): SystemTrends {
  const days = dayRange(today, dayCount);
  const tags = denseSeries(
    topicRows,
    days,
    (name) => (isModelName(name) ? "model" : "topic"),
    canonicalTrendName
  );
  const categories = denseSeries(
    categoryRows,
    days,
    () => "category",
    (name) => name
  );
  return {
    days,
    series: [
      ...topByTotal(
        tags.filter((s) => s.kind === "topic"),
        MAX_TOPICS
      ),
      ...topByTotal(
        tags.filter((s) => s.kind === "model"),
        MAX_MODELS
      ),
      ...topByTotal(categories, categories.length),
    ],
  };
}

export interface WindowStat {
  name: string;
  kind: TrendKind;
  current: number;
  prior: number;
  delta: number;
  isNew: boolean;
}

export function windowStat(
  series: TrendSeries,
  window = COMPARE_WINDOW_DAYS
): WindowStat {
  const completed = series.counts.slice(0, -1);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const current = sum(completed.slice(-window));
  const prior = sum(completed.slice(-2 * window, -window));
  const before = sum(completed.slice(0, -window));
  return {
    name: series.name,
    kind: series.kind,
    current,
    prior,
    delta: current - prior,
    isNew: before === 0 && current > 0,
  };
}

export function risers(
  series: TrendSeries[],
  kind: TrendKind,
  limit = 6
): WindowStat[] {
  return series
    .filter((s) => s.kind === kind)
    .map((s) => windowStat(s))
    .filter((s) => s.delta > 0 && s.current >= MIN_CURRENT_MENTIONS)
    .sort((a, b) => b.delta - a.delta || b.current - a.current)
    .slice(0, limit);
}

export interface RankedStat extends WindowStat {
  rank: number;
  priorRank: number | null;
}

export function rankModels(series: TrendSeries[]): RankedStat[] {
  const stats = series
    .filter((s) => s.kind === "model")
    .map((s) => windowStat(s));
  const priorOrder = stats
    .filter((s) => s.prior > 0)
    .sort((a, b) => b.prior - a.prior || a.name.localeCompare(b.name))
    .map((s) => s.name);
  return stats
    .filter((s) => s.current > 0)
    .sort((a, b) => b.current - a.current || a.name.localeCompare(b.name))
    .map((s, i) => {
      const at = priorOrder.indexOf(s.name);
      return { ...s, rank: i + 1, priorRank: at < 0 ? null : at + 1 };
    });
}

export interface TrendInsights {
  biggestRiser: WindowStat | null;
  newEntrant: WindowStat | null;
  topModel: WindowStat | null;
  volume: { current: number; prior: number; changePct: number | null };
}

export function trendInsights(trends: SystemTrends): TrendInsights {
  const tags = trends.series.filter((s) => s.kind !== "category");
  const stats = tags.map((s) => windowStat(s));
  const riser =
    [...stats]
      .filter((s) => s.delta > 0 && s.current >= MIN_CURRENT_MENTIONS)
      .sort((a, b) => b.delta - a.delta)[0] ?? null;
  const entrant =
    stats
      .filter((s) => s.isNew && s.current >= MIN_CURRENT_MENTIONS)
      .sort((a, b) => b.current - a.current)[0] ?? null;
  const topModel =
    stats
      .filter((s) => s.kind === "model" && s.current > 0)
      .sort((a, b) => b.current - a.current)[0] ?? null;
  const categories = trends.series
    .filter((s) => s.kind === "category")
    .map((s) => windowStat(s));
  const current = categories.reduce((a, s) => a + s.current, 0);
  const prior = categories.reduce((a, s) => a + s.prior, 0);
  return {
    biggestRiser: riser,
    newEntrant: entrant,
    topModel,
    volume: {
      current,
      prior,
      changePct:
        prior > 0 ? Math.round(((current - prior) / prior) * 100) : null,
    },
  };
}

export function parseTrack(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const name = canonicalTrendName(part).replace(/[^a-z0-9.-]/g, "");
    if (name && !out.includes(name)) out.push(name);
    if (out.length === MAX_TRACKED) break;
  }
  return out;
}

export function formatTrack(names: string[]): string | undefined {
  return names.length > 0 ? names.slice(0, MAX_TRACKED).join(",") : undefined;
}

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function trackSlots(
  names: string[],
  slotCount = MAX_TRACKED
): Map<string, number> {
  const taken = new Set<number>();
  const out = new Map<string, number>();
  for (const name of names.slice(0, slotCount)) {
    let slot = hashName(name) % slotCount;
    while (taken.has(slot)) slot = (slot + 1) % slotCount;
    taken.add(slot);
    out.set(name, slot);
  }
  return out;
}

/** One facet value's story counts: the last 24 hours and the 7 days before. */
export interface TagWindowRow {
  facet: string;
  value: string;
  last24h: number;
  prior7d: number;
}

export interface TagVelocity extends TagWindowRow {
  /** Last 24h against the prior daily mean, both plus one. */
  velocity: number;
}

export const VELOCITY_BASELINE_DAYS = 7;

/**
 * Facet values rising fastest: stories in the last 24 hours against the
 * daily mean of the 7 days before, smoothed by one on both sides so a value
 * seen once is not infinitely hot. A value needs MIN_CURRENT_MENTIONS stories
 * in the last 24 hours and more than its daily mean.
 */
export function tagVelocity(
  rows: readonly TagWindowRow[],
  limit = 12
): TagVelocity[] {
  return rows
    .filter((r) => r.last24h >= MIN_CURRENT_MENTIONS)
    .map((r) => ({
      ...r,
      velocity:
        Math.round(
          ((r.last24h + 1) / (r.prior7d / VELOCITY_BASELINE_DAYS + 1)) * 100
        ) / 100,
    }))
    .filter((r) => r.velocity > 1)
    .sort(
      (a, b) =>
        b.velocity - a.velocity ||
        b.last24h - a.last24h ||
        a.value.localeCompare(b.value)
    )
    .slice(0, limit);
}
