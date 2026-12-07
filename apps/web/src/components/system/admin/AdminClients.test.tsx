/** @vitest-environment happy-dom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AdminClients, iphoneRows, pivotClientDays } from "./AdminClients";

afterEach(cleanup);

const usage = {
  status: "ok" as const,
  windowDays: 7,
  daily: [
    { day: "2026-11-28", client: "ios-app" as const, hits: 5 },
    { day: "2026-11-27", client: "ios-app" as const, hits: 3 },
    { day: "2026-11-28", client: "web" as const, hits: 40 },
  ],
  versions: [
    {
      client: "ios-app" as const,
      version: "0.1.0+12",
      hits: 8,
      lastSeen: "2026-11-28T12:30:01.000Z",
    },
  ],
  active: [{ day: "2026-11-28", dau: 5, mau: 1, installs: 1 }],
};

describe("pivotClientDays", () => {
  it("lists days oldest first and the busiest client first", () => {
    const { days, rows } = pivotClientDays(usage.daily);
    expect(days).toEqual(["2026-11-27", "2026-11-28"]);
    expect(rows.map((r) => r.client)).toEqual(["web", "ios-app"]);
    expect(rows[1]?.byDay.get("2026-11-27")).toBe(3);
  });
});

describe("AdminClients", () => {
  it("shows hits per client per day and each app version", () => {
    render(<AdminClients usage={usage} />);
    expect(screen.getByText("ios-app 0.1.0+12")).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
    expect(screen.getByText(/last 7 days/)).toBeTruthy();
  });

  it("says why there is no data instead of showing zeros", () => {
    render(
      <AdminClients
        usage={{
          status: "unconfigured",
          reason: "CF_ANALYTICS_API_TOKEN unset",
        }}
      />
    );
    expect(screen.getByText(/CF_ANALYTICS_API_TOKEN unset/)).toBeTruthy();
  });
});

describe("iPhone app block", () => {
  const withDev = {
    ...usage,
    windowDays: 14,
    daily: [
      ...usage.daily,
      { day: "2026-11-28", client: "ios-dev" as const, hits: 900 },
    ],
  };
  const store = {
    updatedAt: 1,
    days: [
      {
        day: "2026-11-28",
        installs: 6,
        deletions: 2,
        sessions: 40,
        devices: 9,
      },
      {
        day: "2026-11-27",
        installs: 1,
        deletions: null,
        sessions: null,
        devices: null,
      },
    ],
  };

  it("keeps CI and dev builds out of requests and DAU", () => {
    // 900 ios-dev hits would make the app look busy; they are not users.
    const [row] = iphoneRows(withDev, store);
    expect(row).toMatchObject({
      day: "2026-11-28",
      requests: 5,
      dau: 5,
      devRequests: 900,
    });
  });

  it("joins Apple and Worker numbers by day, newest first, with unknowns as null", () => {
    const rows = iphoneRows(withDev, store);
    expect(rows.map((r) => r.day)).toEqual(["2026-11-28", "2026-11-27"]);
    expect(rows[0]).toMatchObject({
      installs: 6,
      deletions: 2,
      net: 4,
      sessions: 40,
      devices: 9,
    });
    expect(rows[1]).toMatchObject({
      installs: 1,
      net: null,
      sessions: null,
      requests: 3,
    });
  });

  it("says Apple's data is not there yet instead of showing zero installs", () => {
    render(
      <AdminClients
        usage={withDev}
        storeStats={{ days: [], updatedAt: null }}
      />
    );
    expect(screen.getByText(/arrives 1 to 2 days/)).toBeTruthy();
    expect(screen.getAllByText(/not users/).length).toBeGreaterThan(0);
  });

  it("shows the Apple columns when data exists", () => {
    render(<AdminClients usage={withDev} storeStats={store} />);
    expect(screen.queryByText(/arrives 1 to 2 days/)).toBeNull();
    expect(screen.getByText("net")).toBeTruthy();
  });
});
