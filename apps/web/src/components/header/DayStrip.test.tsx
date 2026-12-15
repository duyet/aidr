/** @vitest-environment happy-dom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFS, type Prefs, PrefsContext } from "../../lib/prefs";
import type { FeedResponse } from "../../lib/types";
import { DayStrip } from "./DayStrip";

const router = vi.hoisted(() => ({
  loaderData: undefined as unknown,
  q: undefined as string | undefined,
}));

vi.mock("@tanstack/react-router", () => ({
  useMatches: ({ select }: { select: (m: unknown[]) => unknown }) =>
    select(
      router.loaderData === undefined
        ? [{ routeId: "__root__" }]
        : [
            { routeId: "__root__" },
            { routeId: "/", loaderData: router.loaderData },
          ]
    ),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
    select({ location: { search: router.q ? { q: router.q } : {} } }),
}));

const feed = {
  tldr: null,
  days: [
    { date: "2026-11-15", items: [], categoryCounts: {}, totalItems: 118 },
  ],
  categories: [],
  trending: [],
  totalStories: 118,
  updatedAt: 1_780_000_000_000,
  lastFetchedAt: null,
  hasMore: true,
} as FeedResponse;

function renderStrip(prefs: Partial<Prefs> = {}) {
  return render(
    <PrefsContext.Provider
      value={{ prefs: { ...DEFAULT_PREFS, ...prefs }, setPrefs: () => {} }}
    >
      <DayStrip lang="en" />
    </PrefsContext.Provider>
  );
}

afterEach(() => {
  cleanup();
  router.loaderData = undefined;
  router.q = undefined;
});

describe("DayStrip", () => {
  it("shows the home day with its count and a link back one day", () => {
    router.loaderData = feed;
    renderStrip();
    const nav = screen.getByRole("navigation", { name: "Day" });
    expect(nav.className).toContain("justify-start");
    expect(nav.className).not.toContain("justify-center");
    expect(nav.className).toContain("px-4");
    expect(screen.getByText(/Nov 15/)).toBeTruthy();
    expect(screen.getByText(/118 stories/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Previous day" }).getAttribute("href")
    ).toBe("/date/2026-11-14?lang=en");
    expect(
      screen.getByRole("button", { name: "Next day" }).hasAttribute("disabled")
    ).toBe(true);
  });

  it("stays out of every route but the home page", () => {
    renderStrip();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("stays out of a search and of the newspaper layout", () => {
    router.loaderData = feed;
    router.q = "claude";
    const { unmount } = renderStrip();
    expect(screen.queryByRole("navigation")).toBeNull();
    unmount();
    router.q = undefined;
    renderStrip({ layout: "newspaper" });
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
