/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LangContext } from "../lib/lang-context";
import { DEFAULT_PREFS, type Prefs, PrefsContext } from "../lib/prefs";
import type { FeedItem, FeedResponse, TldrBullet } from "../lib/types";
import { Route } from "./index";

vi.mock("../components/SuggestTranslation", () => ({
  SuggestTranslation: () => null,
  SuggestionBadge: () => null,
}));
vi.mock("../lib/vote-fn", () => ({
  castStoryVote: () => Promise.resolve({ myVote: 0, voteNet: 0, rankScore: 0 }),
  fetchMyVotes: () => Promise.resolve({ votes: {}, nets: {} }),
}));
vi.mock("../lib/analytics/reads", () => ({ recordRead: vi.fn() }));
vi.mock("../lib/analytics/track", () => ({ track: vi.fn() }));
vi.mock("../lib/feed-fn", () => ({ fetchFeed: vi.fn() }));
vi.mock("../lib/feed-cache", () => ({
  setCachedFeed: vi.fn(),
  setFeedMeta: vi.fn(),
}));
vi.mock("../components/TldrSection", () => ({
  TldrFooter: () => null,
  TldrSection: ({
    bullets,
    secondBullets,
  }: {
    bullets: TldrBullet[];
    secondBullets?: TldrBullet[];
  }) => (
    <ul aria-label="digest">
      {bullets.map((b) => (
        <li key={b.text}>{b.text}</li>
      ))}
      {(secondBullets ?? []).map((b) => (
        <li key={b.text} data-second="">
          {b.text}
        </li>
      ))}
    </ul>
  ),
}));

function item(id: string, title: string, category: string): FeedItem {
  return {
    id: id.padEnd(16, "0"),
    url: "https://www.example.com/post",
    title,
    title_vi: null,
    summary: null,
    summary_vi: null,
    category,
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

const items = [
  item("a1", "Lead model story", "Models"),
  item("b1", "Chip supply story", "Chips"),
  item("a2", "Second model story", "Models"),
];

const feed: FeedResponse = {
  tldr: {
    date: "2026-11-15",
    bullets_en: [
      { text: "Digest about models", item_ids: [items[0].id] },
      { text: "Digest about chips", item_ids: [items[1].id] },
      { text: "Digest with no story" },
    ],
    bullets_vi: [],
  },
  days: [
    {
      date: "2026-11-15",
      items,
      categoryCounts: { Models: 2, Chips: 1 },
    },
    {
      date: "2026-11-14",
      items: [item("c1", "Yesterday story", "Models")],
      categoryCounts: { Models: 1 },
    },
  ],
  categories: [
    { name: "Models", count: 2 },
    { name: "Chips", count: 1 },
  ],
  trending: [{ tag: "Nvidia", count: 4 }],
  totalStories: 4,
  updatedAt: 1_780_000_000_000,
  lastFetchedAt: 1_779_999_000,
  hasMore: false,
};

function withManyStories(base: FeedResponse): FeedResponse {
  const many = Array.from({ length: 12 }, (_, i) =>
    item(`s${i}`, i === 0 ? "Lead model story" : `Story ${i + 1}`, "Models")
  );
  return {
    ...base,
    days: [{ ...base.days[0], items: many }, ...base.days.slice(1)],
  };
}

function renderHome(
  prefs: Partial<Prefs> = {},
  search: { q?: string } = {},
  loaded: FeedResponse = feed
) {
  vi.spyOn(Route, "useSearch").mockReturnValue(search as never);
  vi.spyOn(Route, "useLoaderData").mockReturnValue(loaded as never);
  const Page = Route.options.component as () => ReactElement;
  return render(
    <LangContext.Provider value="en">
      <PrefsContext.Provider
        value={{ prefs: { ...DEFAULT_PREFS, ...prefs }, setPrefs: () => {} }}
      >
        <Page />
      </PrefsContext.Provider>
    </LangContext.Provider>
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => {}))
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("home composition", () => {
  it("stacks the day, the big story, the numbered brief, the list and the rail", () => {
    renderHome();
    const order = [
      screen.getByRole("heading", { name: "Sunday, November 15" }),
      screen.getByRole("heading", { name: "Lead model story" }),
      screen.getByRole("heading", { name: "Chip supply story" }),
      screen.getByRole("heading", { name: "More today" }),
      // The first is the weekly sign-up, hidden outside version B of its test.
      screen.getAllByRole("complementary").at(-1) as HTMLElement,
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it("shows each story once: the list leaves out what the brief shows", () => {
    renderHome();
    expect(screen.getAllByText("Lead model story")).toHaveLength(1);
    expect(screen.getAllByText("Chip supply story")).toHaveLength(1);
    expect(screen.getAllByText("Second model story")).toHaveLength(1);
  });

  it("links one day back", () => {
    renderHome();
    expect(
      screen.getByRole("link", { name: "Previous day" }).getAttribute("href")
    ).toBe("/date/2026-11-14?lang=en");
  });

  it("shows a trending name in any version, never a piece of a headline", () => {
    renderHome(
      {},
      {},
      {
        ...feed,
        learnedKeywords: ["Zorblat 4"],
        trending: [
          { tag: "Scores 60", count: 9 },
          { tag: "Zorblat 5", count: 3 },
        ],
      }
    );
    expect(screen.getByRole("button", { name: "Zorblat 5" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scores 60" })).toBeNull();
  });

  it("prints the brief's sentence under the headline, or as the headline of a bullet with no story", () => {
    renderHome();
    expect(screen.getByText("Digest about models").closest("h3")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Digest with no story" })
    ).toBeTruthy();
  });

  it("falls back to the lead and cards when the day has no brief", () => {
    renderHome({}, {}, { ...withManyStories(feed), tldr: null });
    expect(screen.getAllByRole("article")).toHaveLength(1 + 6);
    expect(screen.queryByText(/in the brief/)).toBeNull();
  });

  it("filters the brief and the list together when a topic chip is chosen", () => {
    renderHome({ feedDays: 1 });
    expect(screen.getByText("Digest about chips")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Chips 1" }));
    expect(
      screen.getByRole("heading", { name: "Chip supply story" })
    ).toBeTruthy();
    expect(screen.queryByText("Lead model story")).toBeNull();
    expect(screen.queryByText("Second model story")).toBeNull();
    expect(screen.getByText("Digest about chips")).toBeTruthy();
    expect(screen.queryByText("Digest about models")).toBeNull();
    expect(screen.queryByText("Digest with no story")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    expect(screen.getByText("Digest about models")).toBeTruthy();
    expect(screen.getByText("Digest with no story")).toBeTruthy();
  });

  it("adds the other language's own title in bilingual mode only", () => {
    const both: FeedResponse = {
      ...feed,
      days: [
        {
          ...feed.days[0],
          items: [{ ...items[0], title_vi: "Tin model dẫn đầu" }, items[1]],
        },
      ],
    };
    renderHome({ bilingual: true, bilingualFirst: "en" }, {}, both);
    expect(screen.getByText("Tin model dẫn đầu").getAttribute("lang")).toBe(
      "vi"
    );
    cleanup();
    renderHome({ bilingual: false }, {}, both);
    expect(screen.queryByText("Tin model dẫn đầu")).toBeNull();
  });

  it("marks a trending tag pressed when it is chosen in the rail", () => {
    renderHome({ feedDays: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Nvidia 4" }));
    expect(
      screen
        .getByRole("button", { name: "Nvidia 4" })
        .getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Nvidia" })
        .getAttribute("aria-pressed")
    ).toBe("true");
  });
});

describe("home sections", () => {
  it("keeps the lead story but drops the ranked list and older days with the list off", () => {
    renderHome({
      feedDays: 1,
      sections: { ...DEFAULT_PREFS.sections, days: false },
    });
    expect(
      screen.getByRole("heading", { name: "Lead model story" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Ranked today" })).toBeNull();
    expect(screen.queryByText("Second model story")).toBeNull();
  });

  it("drops the topic chips, the digest and trending with those sections off", () => {
    renderHome({
      feedDays: 1,
      sections: {
        ...DEFAULT_PREFS.sections,
        categories: false,
        tldr: false,
        trending: false,
      },
    });
    expect(screen.queryByRole("button", { name: "All topics" })).toBeNull();
    expect(screen.queryByText("Digest about models")).toBeNull();
    expect(screen.queryByRole("button", { name: "Nvidia 4" })).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Lead model story" })
    ).toBeTruthy();
  });
});

describe("search results", () => {
  it("lists matches as plain days: no header, chips, digest, lead or rail", () => {
    renderHome({}, { q: "model" });
    expect(screen.getByText(/Results for/)).toBeTruthy();
    expect(screen.getByText("Lead model story")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Topics" })).toBeNull();
    expect(screen.queryByRole("list", { name: "digest" })).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Ranked today" })).toBeNull();
  });

  it("shows the matches even with the ranked list section off", () => {
    renderHome(
      { sections: { ...DEFAULT_PREFS.sections, days: false } },
      { q: "model" }
    );
    expect(screen.getByText("Lead model story")).toBeTruthy();
  });
});
