import {
  type AnalyticsRollup,
  mergeUsageActive,
  mergeUsageDaily,
  readBasinRollup,
} from "../../worker/analytics-archive.js";
import { CF_ACCOUNT_ID } from "../../worker/traffic.js";
import type { Env } from "../../worker/types.js";
import type { DayCount } from "./system-queries";
import type { ClientBucket } from "./usage";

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

export interface ClientUsageRow {
  name: string;
  count: number;
  recent: number;
}

/** Release builds only. `devices` is the first open ever. `opened` is the
 *  first open on `day`. `openedMonth` is the first open in that month. The
 *  same person is not added again inside a day or a month. */
export interface HumanFloor {
  devices: number;
  day: string | null;
  opened: number;
  month: string | null;
  openedMonth: number;
}

export interface UsageHistory {
  status: UsageHistoryStatus;
  from: string | null;
  to: string | null;
  requestsPerDay: DayCount[];
  byClient: ClientUsageRow[];
  humans: HumanFloor;
  readersPerDay: DayCount[];
  installsPerDay: DayCount[];
}

const RECENT_DAYS = 14;

function noHumans(): HumanFloor {
  return { devices: 0, day: null, opened: 0, month: null, openedMonth: 0 };
}

function empty(status: UsageHistoryStatus): UsageHistory {
  return {
    status,
    from: null,
    to: null,
    requestsPerDay: [],
    byClient: [],
    humans: noHumans(),
    readersPerDay: [],
    installsPerDay: [],
  };
}

function dayShift(day: string, back: number): string {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time)) return day;
  return new Date(time - back * 86_400_000).toISOString().slice(0, 10);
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
    (row) => CLIENTS.has(row.client)
  );
  const active = mergeUsageActive(rollup.usageActive, [], CF_ACCOUNT_ID);
  const requests = new Map<string, number>();
  const clients = new Map<string, number>();
  for (const row of daily) {
    requests.set(row.day, (requests.get(row.day) ?? 0) + row.hits);
    clients.set(row.client, (clients.get(row.client) ?? 0) + row.hits);
  }
  const requestsPerDay = byDate(requests);
  const newest = requestsPerDay.at(-1)?.date ?? null;
  const recentFrom = newest ? dayShift(newest, RECENT_DAYS - 1) : null;
  const recent = new Map<string, number>();
  for (const row of daily) {
    if (recentFrom && row.day >= recentFrom) {
      recent.set(row.client, (recent.get(row.client) ?? 0) + row.hits);
    }
  }
  const readers = new Map<string, number>();
  const installs = new Map<string, number>();
  const months = new Map<string, number>();
  let devices = 0;
  for (const row of active) {
    readers.set(row.day, (readers.get(row.day) ?? 0) + row.dau);
    installs.set(row.day, (installs.get(row.day) ?? 0) + row.installs);
    devices += row.installs;
    const month = row.day.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + row.mau);
  }
  const readersPerDay = byDate(readers);
  const lastOpen = readersPerDay.at(-1);
  const month = lastOpen ? lastOpen.date.slice(0, 7) : null;
  return {
    status: "ok",
    from: requestsPerDay[0]?.date ?? null,
    to: newest,
    requestsPerDay,
    byClient: [...clients]
      .map(([name, count]) => ({
        name: CLIENT_LABELS[name] ?? name,
        count: round(count),
        recent: round(recent.get(name) ?? 0),
      }))
      .sort((a, b) => b.count - a.count),
    humans: {
      devices: round(devices),
      day: lastOpen?.date ?? null,
      opened: lastOpen?.count ?? 0,
      month,
      openedMonth: round(month ? (months.get(month) ?? 0) : 0),
    },
    readersPerDay,
    installsPerDay: byDate(installs),
  };
}

export async function loadUsageHistory(
  env: Pick<Env, "BASIN_SQL_TOKEN"> | undefined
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
