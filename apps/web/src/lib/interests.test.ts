import { describe, expect, it } from "vitest";
import {
  cleanInterests,
  INTEREST_IDS,
  INTEREST_TITLES,
  type InterestId,
  matchesInterest,
  personalizeDays,
  ROLE_TITLES,
  ROLES,
  TIMELINES,
  timelineOfPushKind,
} from "./interests";
import type { DayGroup, FeedItem } from "./types";

function item(id: string, over: Partial<FeedItem> = {}): FeedItem {
  return {
    id,
    url: "https://www.example.com/post",
    source_id: "hn",
    title: "Quiet update",
    category: "Other",
    tags: [],
    ...over,
  } as FeedItem;
}

const matches = (over: Partial<FeedItem>, id: InterestId) =>
  matchesInterest(item("x", over), id);

describe("matching", () => {
  it.each<[InterestId, string]>([
    ["papers", "Research"],
    ["models", "Releases"],
    ["agents", "Frameworks"],
    ["products", "Products"],
    ["openSource", "Open Source"],
    ["chips", "Infra"],
    ["business", "Funding"],
    ["policy", "Regulation"],
  ])("%s takes the %s category", (id, category) => {
    expect(matches({ category }, id)).toBe(true);
    expect(matches({ category: "Other" }, id)).toBe(false);
  });

  it.each<[InterestId, string]>([
    ["policy", "copyright"],
    ["engineering", "MCP"],
    ["finance", "banking"],
    ["news", "journalism"],
    ["marketing", "advertising"],
    ["safety", "Safety"],
    ["security", "cyberattack"],
    ["geopolitics", "export-controls"],
    ["energy", "data-center"],
    ["science", "alphafold"],
  ])("%s takes the %s tag", (id, tag) => {
    expect(matches({ tags: [tag] }, id)).toBe(true);
  });

  it.each<[InterestId, string]>([
    ["policy", "Author SUES lab"],
    ["engineering", "A faster compiler"],
    ["finance", "Banks adopt agents"],
    ["news", "Newsrooms try chatbots"],
    ["marketing", "Ads come to chat"],
    ["safety", "A new jailbreak beats the guardrails"],
    ["security", "Hackers used agents in a phishing wave"],
    ["geopolitics", "New export controls on chips to China"],
    ["energy", "A data centre gets its own nuclear plant"],
    ["science", "Mathematicians check a proof"],
  ])("%s takes the title %s", (id, title) => {
    expect(matches({ title }, id)).toBe(true);
  });

  it("matches whole words only", () => {
    expect(matches({ title: "Roadside heads" }, "marketing")).toBe(false);
    expect(matches({ title: "Pursues goals" }, "policy")).toBe(false);
    expect(matches({ title: "Aftermath of the launch" }, "science")).toBe(
      false
    );
  });

  it("leaves loose words to other topics", () => {
    // "security" and "energy" alone name too many unrelated stories.
    expect(
      matches({ title: "Social Security plans a chatbot" }, "security")
    ).toBe(false);
    expect(matches({ title: "An energy-efficient decoder" }, "energy")).toBe(
      false
    );
  });

  it("keeps the paper link rule for Papers alone", () => {
    const paper = { url: "https://arxiv.org/abs/2601.01234" };
    expect(matches(paper, "papers")).toBe(true);
    expect(matches(paper, "models")).toBe(false);
    expect(matches({ source_id: "hf-papers" }, "papers")).toBe(true);
  });

  it("names every topic and role, and roles use real topics", () => {
    expect(Object.keys(INTEREST_TITLES).sort()).toEqual(
      [...INTEREST_IDS].sort()
    );
    expect(Object.keys(ROLE_TITLES).sort()).toEqual(
      ROLES.map((r) => r.id).sort()
    );
    for (const role of ROLES) {
      expect(cleanInterests(role.interests)).toHaveLength(
        role.interests.length
      );
    }
  });

  it("appends new topics, so a stored choice keeps its order", () => {
    expect(INTEREST_IDS.slice(0, 12)).toEqual([
      "papers",
      "models",
      "agents",
      "products",
      "openSource",
      "chips",
      "business",
      "policy",
      "engineering",
      "finance",
      "news",
      "marketing",
    ]);
    expect(INTEREST_IDS.slice(12)).toEqual([
      "safety",
      "security",
      "geopolitics",
      "energy",
      "science",
    ]);
  });

  it("drops unknown and repeated stored ids", () => {
    expect(cleanInterests(["chips", "nope", "chips", "papers"])).toEqual([
      "papers",
      "chips",
    ]);
    expect(cleanInterests("chips")).toEqual([]);
  });
});

describe("personalizeDays", () => {
  const chip = { category: "Chips" };
  const day: DayGroup = {
    date: "2026-12-11",
    items: [
      item("1"),
      item("2"),
      item("3"),
      item("4"),
      item("5", chip),
      item("6"),
      item("7", chip),
    ],
    categoryCounts: { Other: 5, Chips: 2 },
  };
  const ids = (days: DayGroup[]) => days.map((d) => d.items.map((i) => i.id));

  it("keeps the top 3, then matches, then the rest, each in order", () => {
    const [out] = personalizeDays([day], {
      interests: ["chips"],
      onlyMyTopics: false,
    });
    expect(ids([out])).toEqual([["1", "2", "3", "5", "7", "4", "6"]]);
    expect(out.rankedIds).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
  });

  it("changes nothing without topics, even with the filter on", () => {
    for (const onlyMyTopics of [false, true]) {
      expect(personalizeDays([day], { interests: [], onlyMyTopics })).toEqual([
        day,
      ]);
    }
  });

  it("filters to matches and drops emptied days", () => {
    const quiet = { ...day, date: "2026-12-10", items: [item("8")] };
    const out = personalizeDays([day, quiet], {
      interests: ["chips"],
      onlyMyTopics: true,
    });
    expect(ids(out)).toEqual([["5", "7"]]);
    expect(out[0].categoryCounts).toEqual({ Chips: 2 });
  });
});

describe("timelines", () => {
  it("names the three timelines in order", () => {
    expect(TIMELINES.map((t) => t.id)).toEqual(["news", "papers", "models"]);
  });

  it("puts each push kind in exactly one timeline", () => {
    const all = TIMELINES.flatMap((t) => t.push);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each([
    ["trending", "news"],
    ["edition", "news"],
    ["weekly", "news"],
    ["paper", "papers"],
    ["models", "models"],
    ["nope", null],
  ])("%s belongs to %s", (kind, timeline) => {
    expect(timelineOfPushKind(kind)).toBe(timeline);
  });
});
