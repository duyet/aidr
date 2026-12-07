import type { ClientUsageReport } from "../../../../worker/client-usage";
import type { StoreStatsReport } from "../../../../worker/ios-store-stats";
import { AdminSection } from "./AdminSection";

export function pivotClientDays(
  daily: Extract<ClientUsageReport, { status: "ok" }>["daily"]
) {
  const days = [...new Set(daily.map((row) => row.day))].sort();
  const clients = new Map<string, Map<string, number>>();
  for (const { day, client, hits } of daily) {
    const row = clients.get(client) ?? new Map<string, number>();
    row.set(day, (row.get(day) ?? 0) + hits);
    clients.set(client, row);
  }
  const rows = [...clients].map(([client, byDay]) => ({
    client,
    byDay,
    total: [...byDay.values()].reduce((sum, hits) => sum + hits, 0),
  }));
  return { days, rows: rows.sort((a, b) => b.total - a.total) };
}

type OkUsage = Extract<ClientUsageReport, { status: "ok" }>;

export interface IphoneRow {
  day: string;
  /** App Store Connect, a floor; null when Apple has not reported it. */
  installs: number | null;
  deletions: number | null;
  net: number | null;
  sessions: number | null;
  devices: number | null;
  /** Requests from released builds (`ios-app`). */
  requests: number;
  /** Daily active readers of released builds. */
  dau: number;
  /** CI and smoke-test requests (`ios-dev`): never users, never in dau. */
  devRequests: number;
}

/** Newest day first, over the union of days either source knows. */
export function iphoneRows(
  usage: OkUsage,
  store: StoreStatsReport | null,
  limit = 14
): IphoneRow[] {
  const hits = (client: string) => {
    const out = new Map<string, number>();
    for (const row of usage.daily)
      if (row.client === client)
        out.set(row.day, (out.get(row.day) ?? 0) + row.hits);
    return out;
  };
  const real = hits("ios-app");
  const dev = hits("ios-dev");
  const dau = new Map(usage.active.map((row) => [row.day, row.dau]));
  const apple = new Map((store?.days ?? []).map((row) => [row.day, row]));
  const days = new Set([
    ...real.keys(),
    ...dev.keys(),
    ...dau.keys(),
    ...apple.keys(),
  ]);
  return [...days]
    .sort()
    .reverse()
    .slice(0, limit)
    .map((day) => {
      const a = apple.get(day);
      const installs = a?.installs ?? null;
      const deletions = a?.deletions ?? null;
      return {
        day,
        installs,
        deletions,
        net:
          installs === null || deletions === null ? null : installs - deletions,
        sessions: a?.sessions ?? null,
        devices: a?.devices ?? null,
        requests: real.get(day) ?? 0,
        dau: dau.get(day) ?? 0,
        devRequests: dev.get(day) ?? 0,
      };
    });
}

const cell = (value: number | null) => (value === null ? "–" : value);

function IphoneApp({
  usage,
  store,
}: {
  usage: OkUsage;
  store: StoreStatsReport | null;
}) {
  const rows = iphoneRows(usage, store);
  const hasApple = (store?.days.length ?? 0) > 0;
  return (
    <div className="mt-3">
      <h4 className="text-xs font-medium">iPhone app</h4>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Installs to devices come from App Store Connect and are a floor: Apple
        withholds small counts. Requests and DAU are the Worker's own, for
        released builds only. CI and smoke-test builds (ios-dev) are listed
        apart and are not users.
      </p>
      {!hasApple && (
        <p className="mt-1 text-xs text-muted-foreground">
          No App Store Connect data yet. Apple's first data arrives 1 to 2 days
          after the report request, then the daily ios-analytics run posts it.
        </p>
      )}
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="py-1 pr-2 font-normal">day</th>
              <th className="py-1 pr-2 font-normal text-right">installs</th>
              <th className="py-1 pr-2 font-normal text-right">deletions</th>
              <th className="py-1 pr-2 font-normal text-right">net</th>
              <th className="py-1 pr-2 font-normal text-right">sessions</th>
              <th className="py-1 pr-2 font-normal text-right">devices</th>
              <th className="py-1 pr-2 font-normal text-right">requests</th>
              <th className="py-1 pr-2 font-normal text-right">DAU</th>
              <th className="py-1 pr-2 font-normal text-right">
                CI/dev req (not users)
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.day} className="border-b border-border/50">
                <td className="py-1 pr-2 font-mono">{row.day.slice(5)}</td>
                {[
                  row.installs,
                  row.deletions,
                  row.net,
                  row.sessions,
                  row.devices,
                ].map((value, i) => (
                  <td key={i} className="py-1 pr-2 text-right tabular-nums">
                    {cell(value)}
                  </td>
                ))}
                <td className="py-1 pr-2 text-right tabular-nums">
                  {row.requests}
                </td>
                <td className="py-1 pr-2 text-right tabular-nums">{row.dau}</td>
                <td className="py-1 pr-2 text-right tabular-nums text-muted-foreground">
                  {row.devRequests}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminClients({
  usage,
  storeStats = null,
}: {
  usage: ClientUsageReport | null;
  storeStats?: StoreStatsReport | null;
}) {
  if (usage?.status !== "ok") {
    return (
      <AdminSection title="API clients">
        <p className="mt-1 text-xs text-muted-foreground">
          {usage ? `${usage.status}: ${usage.reason}` : "No clients loaded."}
        </p>
      </AdminSection>
    );
  }
  const { days, rows } = pivotClientDays(usage.daily);
  return (
    <AdminSection title={`API clients, last ${usage.windowDays} days`}>
      {rows.length === 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">No requests yet.</p>
      ) : (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-left text-muted-foreground">
                <th className="py-1 pr-2 font-normal">client</th>
                {days.map((day) => (
                  <th
                    key={day}
                    className="py-1 pr-2 font-normal text-right tabular-nums"
                  >
                    {day.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ client, byDay }) => (
                <tr key={client} className="border-b border-border/50">
                  <td className="py-1 pr-2 font-mono">{client}</td>
                  {days.map((day) => (
                    <td key={day} className="py-1 pr-2 text-right tabular-nums">
                      {byDay.get(day) ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {usage.versions.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs">
          {usage.versions.map(({ client, version, hits, lastSeen }) => (
            <li key={`${client}-${version}`}>
              <span className="font-mono">
                {client} {version}
              </span>
              <span className="text-muted-foreground">
                {" "}
                — {hits} req, last {lastSeen.slice(0, 16).replace("T", " ")}Z
              </span>
            </li>
          ))}
        </ul>
      )}
      <IphoneApp usage={usage} store={storeStats} />
    </AdminSection>
  );
}
