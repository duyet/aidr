import {
  type AnalyticsRollup,
  mergeUsageActive,
  mergeUsageDaily,
  readBasinRollup,
} from "../../worker/analytics-archive.js";
import type { Env } from "../../worker/types.js";
import { CF_ACCOUNT_ID } from "../../worker/traffic.js";
import type { ClientBucket } from "./usage";
import type { DayCount, NamedCount } from "./system-queries";

const CLIENTS: ReadonlySet<string> = new Set<ClientBucket>([
  "ios-app",
  "ios-dev",
  "chrome-extension",
  "web",
  "browser",
  "bot",
  "mcp-client",
  "feed-reader",
  "other",
]);

const CLIENT_LABELS: Record<string, string> = {
  "ios-app": "iPhone app",
  "ios-dev": "iPhone dev",
  "chrome-extension": "Chrome extension",
  web: "Web",
  browser: "Browser",
  bot: "Bot",
  "mcp-client": "MCP",
  "feed-reader": "Feed reader",
  other: "Other",
};

export type UsageHistoryStatus = "ok" | "unconfigured" | "unavailable";

export interface UsageHistory {
  status: UsageHistoryStatus;
  from: string | null;
  to: string | null;
  requestsPerDay: DayCount[];
  byClient: NamedCount[];
  readersPerDay: DayCount[];
  installsPerDay: DayCount[];
}

function empty(status: UsageHistoryStatus): UsageHistory {
  return {
    status,
    from: null,
    to: null,
    requestsPerDay: [],
    byClient: [],
    readersPerDay: [],
    installsPerDay: [],
  };
}

function round(value: number): number {
  return Math.round(value);
}

function byDate(counts: Map<string, number>): DayCount[] {
  return [...counts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, count]) => ({ date, count: round(count) }));
}

/** Newest row per account and key, then add accounts. Probe and canary
 *  rows never match a client, so they drop out. */
export function usageHistoryFromRollup(rollup: AnalyticsRollup): UsageHistory {
  const daily = mergeUsageDaily(rollup.usageDaily, [], CF_ACCOUNT_ID).filter(
    (row) => CLIENTS.has(row.client),
  );
  const active = mergeUsageActive(rollup.usageActive, [], CF_ACCOUNT_ID);
  const requests = new Map<string, number>();
  const clients = new Map<string, number>();
  for (const row of daily) {
    requests.set(row.day, (requests.get(row.day) ?? 0) + row.hits);
    clients.set(row.client, (clients.get(row.client) ?? 0) + row.hits);
  }
  const readers = new Map<string, number>();
  const installs = new Map<string, number>();
  for (const row of active) {
    readers.set(row.day, (readers.get(row.day) ?? 0) + row.dau);
    installs.set(row.day, (installs.get(row.day) ?? 0) + row.installs);
  }
  const requestsPerDay = byDate(requests);
  return {
    status: "ok",
    from: requestsPerDay[0]?.date ?? null,
    to: requestsPerDay.at(-1)?.date ?? null,
    requestsPerDay,
    byClient: [...clients]
      .map(([name, count]) => ({
        name: CLIENT_LABELS[name] ?? name,
        count: round(count),
      }))
      .sort((a, b) => b.count - a.count),
    readersPerDay: byDate(readers),
    installsPerDay: byDate(installs),
  };
}

export async function loadUsageHistory(
  env: Pick<Env, "BASIN_SQL_TOKEN"> | undefined,
): Promise<UsageHistory> {
  if (!env?.BASIN_SQL_TOKEN) return empty("unconfigured");
  try {
    const rollup = await readBasinRollup(env);
    if (!rollup) return empty("unavailable");
    return usageHistoryFromRollup(rollup);
  } catch {
    return empty("unavailable");
  }
}
