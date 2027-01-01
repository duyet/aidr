/** @vitest-environment happy-dom */

import { Tabs } from "@aidr/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudienceStats } from "../../lib/audience-queries";
import { useSystemData } from "../../lib/use-system-stats";
import { AudienceTab } from "./AudienceTab";
import { API } from "./endpoints";

vi.mock("../../lib/use-system-stats", () => ({ useSystemData: vi.fn() }));

vi.mock("./AbCard", () => ({ AbCard: () => null }));

vi.mock("./MailStatsCard", () => ({
  MailStatsCard: () => <div data-testid="mail-stats-card" />,
}));

const mockUseSystemData = vi.mocked(useSystemData);

afterEach(() => {
  cleanup();
  mockUseSystemData.mockReset();
});

function statsWith(
  ga4: Partial<AudienceStats["ga4"]>,
  subs: Partial<AudienceStats["subscribers"]> = {}
): AudienceStats {
  return {
    ga4: {
      status: "unconfigured",
      fetchedAt: null,
      audience: null,
      viewsPerDay: [],
      usersPerDay: [],
      topPages: [],
      channels: [],
      sourceMedium: [],
      landingPages: [],
      ...ga4,
    },
    subscribers: {
      confirmed: 0,
      unconfirmed: 0,
      bySource: [],
      byLang: [],
      byDigestSize: [],
      newPerDay: [],
      new7d: 0,
      new28d: 0,
      ...subs,
    },
    pageViews: { days: [], human: 0, bot: 0, unsure: 0 },
  };
}

const AVAILABLE_AUDIENCE = {
  dau: 7,
  mau: 90,
  stickiness: 7.8,
  views28d: 4200,
  sessions28d: 1500,
  newUsers28d: 12,
  views7d: 60,
  avgDailyViews: 20,
};

function respondWith(state: {
  data: AudienceStats | null;
  error?: boolean;
}): void {
  mockUseSystemData.mockReturnValue(state as never);
}

describe("AudienceTab", () => {
  it("reads one audience endpoint", () => {
    respondWith({ data: null });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(mockUseSystemData).toHaveBeenCalledWith(API.audience);
  });

  it("shows page views, DAU, MAU, and stickiness from the snapshot", () => {
    respondWith({
      data: statsWith(
        {
          status: "available",
          audience: AVAILABLE_AUDIENCE,
          fetchedAt: 1_757_000_000,
        },
        { confirmed: 120, new28d: 9, new7d: 3 }
      ),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("Page views")).toBeTruthy();
    expect(screen.getByText("4.2k")).toBeTruthy();
    expect(screen.getByText("Active today")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("Monthly users")).toBeTruthy();
    expect(screen.getByText("90")).toBeTruthy();
    expect(screen.getByText("7.8%")).toBeTruthy();
    expect(screen.getByText("Subscribers")).toBeTruthy();
  });

  it("shows the digest delivery card beside the signup sources", () => {
    respondWith({ data: statsWith({ status: "available" }, { confirmed: 1 }) });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    const sources = screen
      .getByText("Subscribers by signup source")
      .closest("section, div[class]");
    expect(sources).toBeTruthy();
    expect(screen.getByTestId("mail-stats-card")).toBeTruthy();
  });

  it("states an unconfigured GA4 instead of claiming a zero audience", () => {
    respondWith({
      data: statsWith({ status: "unconfigured" }, { confirmed: 12 }),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("GA4 sync has not run yet").length
    ).toBeGreaterThan(0);
    expect(screen.getByText("12")).toBeTruthy();
  });

  it("states a broken snapshot instead of showing a fake zero", () => {
    respondWith({ data: statsWith({ status: "error" }) });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("Snapshot could not be read").length
    ).toBeGreaterThan(0);
    expect(screen.queryByText("0 views")).toBeNull();
  });

  it("labels a stale snapshot with when it was synced", () => {
    const nowSec = Math.floor(Date.now() / 1000);
    respondWith({
      data: statsWith({
        status: "stale",
        audience: AVAILABLE_AUDIENCE,
        fetchedAt: nowSec - 5 * 24 * 60 * 60,
      }),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("4.2k")).toBeTruthy();
    expect(screen.getAllByText("Snapshot 5d ago").length).toBeGreaterThan(0);
  });

  it("names subscriber channels, languages, and digest sizes", () => {
    respondWith({
      data: statsWith(
        { status: "available", audience: AVAILABLE_AUDIENCE },
        {
          confirmed: 120,
          bySource: [
            { name: "extension", count: 60 },
            { name: "blog", count: 40 },
            { name: "unknown", count: 20 },
          ],
          byLang: [{ name: "vi", count: 100 }],
          byDigestSize: [{ size: 5, count: 110 }],
        }
      ),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("Subscribers by signup source")).toBeTruthy();
    expect(screen.getByText("Extension")).toBeTruthy();
    expect(screen.queryByText("Homepage")).toBeNull();
    expect(screen.getByText("Unknown")).toBeTruthy();
    expect(screen.getByText("Vietnamese")).toBeTruthy();
    expect(screen.getByText("5 stories")).toBeTruthy();
  });

  it("shows the bare path for the homepage and never a full origin", () => {
    respondWith({
      data: statsWith({
        status: "available",
        audience: AVAILABLE_AUDIENCE,
        topPages: [
          { name: "https://aidr.today/", count: 300 },
          { name: "/news", count: 120 },
        ],
      }),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("Top pages")).toBeTruthy();
    expect(screen.getByText("/news")).toBeTruthy();
    expect(screen.queryByText("https://aidr.today/")).toBeNull();
  });

  it("shows where readers come from: channels, source / medium, landing pages", () => {
    respondWith({
      data: statsWith(
        {
          status: "available",
          audience: AVAILABLE_AUDIENCE,
          channels: [
            { name: "Organic Social", count: 120 },
            { name: "Direct", count: 80 },
          ],
          sourceMedium: [{ name: "telegram / social", count: 90 }],
          landingPages: [{ name: "https://aidr.today/news", count: 30 }],
        },
        { bySource: [{ name: "extension", count: 6 }] }
      ),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("Channels")).toBeTruthy();
    expect(screen.getByText("Organic Social")).toBeTruthy();
    expect(screen.getByText("120")).toBeTruthy();
    expect(screen.getByText("Direct")).toBeTruthy();
    expect(screen.getByText("Source / medium")).toBeTruthy();
    expect(screen.getByText("telegram / social")).toBeTruthy();
    expect(screen.getByText("Landing pages")).toBeTruthy();
    expect(screen.getByText("/news")).toBeTruthy();
    expect(screen.getByText("Subscribers by signup source")).toBeTruthy();
  });

  it("states an unconfigured GA4 on the acquisition cards", () => {
    respondWith({ data: statsWith({ status: "unconfigured" }) });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("Channels")).toBeTruthy();
    expect(screen.queryByText("No sessions recorded yet.")).toBeNull();
    expect(screen.getAllByText("GA4 sync has not run yet")).toHaveLength(8);
  });

  it("claims no numbers while the endpoint is in flight", () => {
    respondWith({ data: null });
    const { container } = render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(container.textContent).not.toMatch(/\b\d+\b/);
  });

  it("states a transport failure instead of a blank tab", () => {
    respondWith({ data: null, error: true });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );

    expect(screen.getByText("Couldn't load audience data.")).toBeTruthy();
  });

  it("renders a daily point whose date is missing", () => {
    respondWith({
      data: statsWith(
        {
          status: "available",
          audience: AVAILABLE_AUDIENCE,
          viewsPerDay: [{ date: null as unknown as string, count: 3 }],
          usersPerDay: [],
        },
        { confirmed: 1, newPerDay: [] }
      ),
    });
    render(
      <Tabs value="audience">
        <AudienceTab lang="en" />
      </Tabs>
    );
    expect(screen.getByText("Page views per day")).toBeTruthy();
  });

  it("keeps rendering daily charts when the parent renders again", () => {
    respondWith({
      data: statsWith(
        {
          status: "available",
          audience: AVAILABLE_AUDIENCE,
          viewsPerDay: [
            { date: "2026-01-01", count: 10 },
            { date: "2026-01-02", count: 12 },
          ],
          usersPerDay: [{ date: "2026-01-01", count: 4 }],
        },
        {
          confirmed: 3,
          newPerDay: [{ date: "2026-01-01", count: 1 }],
        }
      ),
    });

    function Rerender() {
      const [tick, setTick] = useState(0);
      useEffect(() => {
        setTick(1);
      }, []);
      return (
        <div data-testid="audience-rerender" data-tick={tick}>
          <Tabs value="audience">
            <AudienceTab lang="en" />
          </Tabs>
        </div>
      );
    }

    render(<Rerender />);
    expect(screen.getByTestId("audience-rerender").dataset.tick).toBe("1");
    expect(screen.getByText("Page views per day")).toBeTruthy();
  });
});
