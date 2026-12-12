#!/usr/bin/env node
/**
 * Counts how many published stories each topic in src/lib/interests.json
 * matches, from the live feed. A topic earns its place in the picker with a
 * median of 2 stories a day and at most 2 empty days in the window
 * (plans/personalization-2026-12.md, section 2).
 *
 *   pnpm --filter @aidr/web exec tsx scripts/topic-coverage.ts
 *   pnpm --filter @aidr/web exec tsx scripts/topic-coverage.ts --origin https://aidr.today --days 19
 */
import { INTEREST_IDS, matchesInterest } from "../src/lib/interests";
import type { DayGroup } from "../src/lib/types";

const PAGE_DAYS = 4;

export interface TopicCoverage {
  id: string;
  stories: number;
  share: number;
  medianPerDay: number;
  emptyDays: number;
}

export function topicCoverage(days: readonly DayGroup[]): TopicCoverage[] {
  const total = days.reduce((n, day) => n + day.items.length, 0);
  return INTEREST_IDS.map((id) => {
    const perDay = days
      .map(
        (day) => day.items.filter((item) => matchesInterest(item, id)).length
      )
      .sort((a, b) => a - b);
    const stories = perDay.reduce((n, count) => n + count, 0);
    return {
      id,
      stories,
      share: total === 0 ? 0 : stories / total,
      medianPerDay: perDay[Math.floor(perDay.length / 2)] ?? 0,
      emptyDays: perDay.filter((count) => count === 0).length,
    };
  });
}

async function fetchDays(origin: string, want: number): Promise<DayGroup[]> {
  const days: DayGroup[] = [];
  let before: string | undefined;
  while (days.length < want) {
    const url = new URL("/api/feed", origin);
    url.searchParams.set("days", String(PAGE_DAYS));
    if (before) url.searchParams.set("before", before);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const page = ((await res.json()) as { days?: DayGroup[] }).days ?? [];
    const fresh = page.filter((day) => !days.some((d) => d.date === day.date));
    if (fresh.length === 0) break;
    days.push(...fresh);
    before = days[days.length - 1].date;
  }
  return days.slice(0, want);
}

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : (process.argv[at + 1] ?? fallback);
}

async function main() {
  const days = await fetchDays(
    arg("origin", "https://aidr.today"),
    Number(arg("days", "19"))
  );
  const total = days.reduce((n, day) => n + day.items.length, 0);
  console.log(`${days.length} days, ${total} stories`);
  console.table(
    topicCoverage(days).map((row) => ({
      ...row,
      share: `${(row.share * 100).toFixed(1)}%`,
    }))
  );
}

if (process.argv[1]?.endsWith("topic-coverage.ts")) await main();
