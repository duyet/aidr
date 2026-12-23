/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ClerkModule, ClerkModuleContext } from "../../lib/clerk-user";
import { LangContext } from "../../lib/lang-context";
import { DEFAULT_PREFS, PrefsContext } from "../../lib/prefs";
import type { DayGroup, FeedItem, FeedResponse } from "../../lib/types";
import { GridFeed } from "./GridFeed";

vi.mock("../SuggestTranslation", () => ({
  SuggestTranslation: () => null,
  SuggestionBadge: () => null,
}));
vi.mock("../../lib/vote-fn", () => ({
  castStoryVote: () => Promise.resolve({ myVote: 0, voteNet: 0, rankScore: 0 }),
  fetchMyVotes: () => Promise.resolve({ votes: {}, nets: {} }),
}));
vi.mock("../../lib/analytics/reads", () => ({ recordRead: vi.fn() }));
vi.mock("../../lib/analytics/track", () => ({ track: vi.fn() }));

function item(id: string, title: string): FeedItem {
  return {
    id: id.padEnd(16, "0"),
    url: "https://www.example.com/post",
    title,
    title_vi: null,
    summary: `Summary of ${title}`,
    summary_vi: null,
    category: "Models",
    published_at: 1_700_000_000,
    points: 0,
    comments: 0,
    rank_score: 1,
    source_id: "hn",
    tags: [],
    sources: [],
    llm_tokens: 0,
    source_lang: "en",
    image_url: null,
  };
}

function day(date: string, count: number): DayGroup {
  return {
    date,
    items: Array.from({ length: count }, (_, i) =>
      item(`${date}-${i}`, `${date} story ${i + 1}`)
    ),
    categoryCounts: { Models: count },
  };
}

function feedOf(days: DayGroup[], hasMore = true): FeedResponse {
  return {
    tldr: null,
    days,
    categories: [],
    trending: [],
    totalStories: days.reduce((n, d) => n + d.items.length, 0),
    updatedAt: 0,
    lastFetchedAt: null,
    hasMore,
  };
}

const signedIn = {
  mod: {
    useAuth: () => ({ isLoaded: true, isSignedIn: true }),
  } as never as ClerkModule,
  publishableKey: "pk",
  preloadClerk: () => {},
};
const signedOutWithClerk = {
  ...signedIn,
  mod: {
    useAuth: () => ({ isLoaded: true, isSignedIn: false }),
  } as never as ClerkModule,
};
const noClerk = {
  mod: null,
  publishableKey: undefined,
  preloadClerk: () => {},
};

function tree(
  feed: FeedResponse,
  clerk: typeof signedIn | typeof noClerk,
  onMergeOlder = vi.fn()
) {
  return (
    <LangContext.Provider value="en">
      <ClerkModuleContext.Provider value={clerk}>
        <PrefsContext.Provider
          value={{ prefs: DEFAULT_PREFS, setPrefs: () => {} }}
        >
          <GridFeed
            feed={feed}
            lang="en"
            selectedTag={null}
            selectedCategories={new Set()}
            onMergeOlder={onMergeOlder}
            onLoadDay={() => {}}
          />
        </PrefsContext.Provider>
      </ClerkModuleContext.Provider>
    </LangContext.Provider>
  );
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("first render", () => {
  it("renders the first 20 rows, and a link to the whole day for the rest", () => {
    const html = renderToString(
      tree(feedOf([day("2026-11-15", 118)]), noClerk)
    );
    for (let i = 1; i <= 7 + 20; i++) {
      expect(html).toContain(`2026-11-15 story ${i}<`);
    }
    expect(html).not.toContain("2026-11-15 story 28<");
    expect(html).toContain('href="/date/2026-11-15');
    expect(html).not.toContain("Sign in");
    expect(html).toContain("Load more");
  });

  it("shows every row of the day in place, with no gate", () => {
    render(tree(feedOf([day("2026-11-15", 118)]), noClerk));
    expect(screen.queryByText("2026-11-15 story 118")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Show 91 more" }));
    expect(screen.getByText("2026-11-15 story 118")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Show/ })).toBeNull();
  });

  it("shows the lead, then six cards, then the rest as a list", () => {
    render(tree(feedOf([day("2026-11-15", 12)]), noClerk));
    expect(screen.getAllByRole("article")).toHaveLength(1 + 6);
    expect(screen.getByRole("heading", { name: "More today" })).toBeTruthy();
    expect(screen.getByText("2026-11-15 story 12")).toBeTruthy();
  });

  it("does not show days a refresh brought in that nobody asked for", () => {
    render(tree(feedOf([day("2026-11-15", 3), day("2026-11-14", 3)]), noClerk));
    expect(screen.queryByText("2026-11-14 story 1")).toBeNull();
  });
});

describe("Load more", () => {
  it("loads the next day for a signed-out visitor, with no sign-in link", async () => {
    const merge = vi.fn();
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(feedOf([day("2026-11-14", 2)])),
    });
    render(tree(feedOf([day("2026-11-15", 3)]), noClerk, merge));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0], "https://x.test");
    expect(url.searchParams.get("days")).toBe("1");
    expect(url.searchParams.get("before")).toBe("2026-11-15");
    expect(merge).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("loads the next day when Clerk says the reader is signed out", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(feedOf([day("2026-11-14", 2)])),
    });
    render(tree(feedOf([day("2026-11-15", 3)]), signedOutWithClerk));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("loads exactly one earlier day for a signed-in reader", async () => {
    const merge = vi.fn();
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(feedOf([day("2026-11-14", 2)])),
    });
    render(tree(feedOf([day("2026-11-15", 3)]), signedIn, merge));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0], "https://x.test");
    expect(url.searchParams.get("days")).toBe("1");
    expect(url.searchParams.get("before")).toBe("2026-11-15");
    expect(merge).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("steps back over a day with no stories instead of asking again for the same one", async () => {
    const merge = vi.fn();
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(feedOf([], true)),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(feedOf([day("2026-11-13", 2)])),
      });
    render(tree(feedOf([day("2026-11-15", 3)]), signedIn, merge));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    });
    const befores = fetchMock.mock.calls.map((c) =>
      new URL(c[0], "https://x.test").searchParams.get("before")
    );
    expect(befores).toEqual(["2026-11-15", "2026-11-14"]);
    expect(merge).toHaveBeenCalledTimes(1);
  });

  it("offers a retry when the fetch fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    render(tree(feedOf([day("2026-11-15", 3)]), signedIn));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("has no button when there is nothing earlier", () => {
    render(tree(feedOf([day("2026-11-15", 3)], false), noClerk));
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });
});
