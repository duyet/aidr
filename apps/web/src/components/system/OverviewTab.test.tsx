/** @vitest-environment happy-dom */

import { Tabs } from "@aidr/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountCount } from "../../../worker/account-count.js";
import type { SystemActivity, SystemOverview } from "../../lib/system-queries";
import { useSystemData } from "../../lib/use-system-stats";
import { API } from "./endpoints";
import { OverviewTab } from "./OverviewTab";

vi.mock("../../lib/use-system-stats", () => ({ useSystemData: vi.fn() }));

vi.mock("./DitherCharts", () => ({ ItemsAreaChart: () => null }));
vi.mock("./TokenBurnCard", () => ({ TokenBurnCard: () => null }));

const mockUseSystemData = vi.mocked(useSystemData);

afterEach(() => {
  cleanup();
  mockUseSystemData.mockReset();
});

const OVERVIEW: SystemOverview = {
  totals: {
    items: 1234,
    translations: 1200,
    tldrSnapshots: 900,
    subscribers: 42,
    sources: 5,
    itemSourcesRows: 1234,
    viTitles: 1100,
    viSummaries: 1000,
    contentEdits: 4,
  },
  databaseBytes: 25_000_000,
  tokens: { total: 9_000_000, avgPerItem: 7290 },
  runsToday: 7,
  lastRun: {
    id: "run_1",
    started_at: 1,
    finished_at: 2,
    items_fetched: 30,
    items_new: 12,
    error: null,
    stats: null,
  },
  latestTldrDate: "2026-01-01",
};

const ACTIVITY: SystemActivity = {
  itemsPerDay: [],
  itemsIngestPerDay: [],
  windowDays: 30,
  itemsByStatus: [],
  itemsBySource: [],
  itemsByCategory: [],
};

function serve(states: Partial<Record<string, unknown>>): void {
  mockUseSystemData.mockImplementation((path: string) => {
    return (states[path] ?? { data: null, error: false }) as never;
  });
}

describe("OverviewTab", () => {
  it("promotes signups to a first-class metric of the same row", () => {
    serve({
      [API.overview]: { data: OVERVIEW },
      [API.accounts]: {
        data: { total: 37, source: "d1", status: "available" },
      },
      [API.activity]: { data: ACTIVITY },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    expect(screen.getByText("Signups")).toBeTruthy();
    expect(screen.getByText("37")).toBeTruthy();
    for (const label of [
      "Stories",
      "Tokens",
      "Runs today",
      "Subscribers",
      "Signups",
      "Last run",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("keeps email subscribers distinct from Clerk signups", () => {
    serve({
      [API.overview]: { data: OVERVIEW },
      [API.accounts]: {
        data: { total: 37, source: "d1", status: "available" },
      },
      [API.activity]: { data: ACTIVITY },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    const subscribers = screen.getByText("Subscribers").closest("div");
    const signups = screen.getByText("Signups").closest("div");
    expect(subscribers?.textContent).toContain("42");
    expect(subscribers?.textContent).toContain("Email subscriptions");
    expect(signups?.textContent).toContain("37");
    expect(signups?.textContent).toContain("Clerk accounts");
    expect(subscribers?.textContent).not.toContain("37");
    expect(signups?.textContent).not.toContain("42");
  });

  it("still shows signups while the overview batch is in flight", () => {
    serve({
      [API.overview]: { data: null },
      [API.accounts]: {
        data: { total: 37, source: "d1", status: "available" },
      },
      [API.activity]: { data: null },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    expect(screen.getByText("Signups")).toBeTruthy();
    expect(screen.getByText("37")).toBeTruthy();
    expect(screen.queryByText("Stories")).toBeNull();
    expect(screen.queryByText("1.2K")).toBeNull();
    expect(screen.getByText("Last run")).toBeTruthy();
    expect(screen.queryByText("Healthy")).toBeNull();
  });

  it("keeps signups when the overview batch fails", () => {
    serve({
      [API.overview]: { data: null, error: true },
      [API.accounts]: {
        data: { total: 37, source: "d1", status: "available" },
      },
      [API.activity]: { data: null, error: true },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    expect(screen.getByText("37")).toBeTruthy();
    expect(screen.getAllByText("Couldn't load.").length).toBeGreaterThan(0);
  });

  it("does not paint a signup total before the accounts endpoint answers", () => {
    serve({
      [API.overview]: { data: OVERVIEW },
      [API.accounts]: { data: null },
      [API.activity]: { data: ACTIVITY },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    expect(screen.getByText("Signups")).toBeTruthy();
    expect(screen.queryByText("37")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.queryByText("Unavailable")).toBeNull();
  });

  it("loads the accounts endpoint separately from the overview batch", () => {
    serve({
      [API.overview]: { data: OVERVIEW },
      [API.activity]: { data: ACTIVITY },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    const paths = mockUseSystemData.mock.calls.map(([path]) => path);
    expect(paths).toContain(API.accounts);
    expect(paths).toContain(API.overview);
  });

  it("marks a failed last run instead of calling it healthy", () => {
    serve({
      [API.overview]: {
        data: { ...OVERVIEW, lastRun: { ...OVERVIEW.lastRun!, error: "boom" } },
      },
      [API.accounts]: {
        data: { total: null, source: "d1", status: "unconfigured" },
      } satisfies Record<string, AccountCount>,
      [API.activity]: { data: ACTIVITY },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );

    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("names the window the activity query really used", () => {
    serve({
      [API.overview]: { data: OVERVIEW },
      [API.activity]: { data: { ...ACTIVITY, windowDays: 30 } },
    });
    render(
      <Tabs value="overview">
        <OverviewTab />
      </Tabs>
    );
    expect(screen.getByText("Fetched and added, last 30 days")).toBeTruthy();
  });
});
