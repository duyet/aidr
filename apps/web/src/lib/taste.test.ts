import { describe, expect, it } from "vitest";
import cases from "./fixtures/taste-cases.json";
import type { InterestId } from "./interests";
import {
  applyInterview,
  applySignal,
  arrangeBrief,
  arrangeDay,
  EMPTY_TASTE,
  type InterviewCard,
  interviewDeck,
  interviewRead,
  orderDays,
  parseTaste,
  type Reason,
  TASTE,
  type TasteProfile,
  type TasteSignal,
  tasteDay,
  weightOn,
} from "./taste";
import type { DayGroup, FeedItem, Lang } from "./types";

function item(over: Partial<FeedItem>): FeedItem {
  return {
    url: "https://www.example.com/post",
    source_id: "hn",
    source_lang: "en",
    title: "Quiet update",
    title_vi: null,
    summary: "S",
    summary_vi: null,
    category: "Other",
    tags: [],
    ...over,
  } as FeedItem;
}

const group = (items: Partial<FeedItem>[], date = "2026-12-11"): DayGroup => ({
  date,
  items: items.map(item),
  categoryCounts: {},
});

function label(reason: Reason): string {
  switch (reason.kind) {
    case "picked":
      return `picked:${reason.topic}`;
    case "learned":
      return `${reason.tier}:${reason.key}`;
    default:
      return reason.kind;
  }
}

function standing(profile: TasteProfile, day: number): Record<string, number> {
  return Object.fromEntries(
    Object.entries(profile.weights).map(([key, w]) => [
      key,
      Math.round(weightOn(w, day) * 1000) / 1000,
    ])
  );
}

describe("signals", () => {
  it.each(cases.signals)("$name", (c) => {
    const out = applySignal(
      c.profile as TasteProfile,
      item(c.item),
      c.signal as TasteSignal,
      c.day
    );
    expect(standing(out, c.day)).toEqual(c.weights);
    expect(out.hidden).toEqual(c.hidden);
  });

  it("keeps only the strongest keys", () => {
    let profile = EMPTY_TASTE;
    for (let n = 0; n < TASTE.maxKeys + 20; n++) {
      profile = applySignal(
        profile,
        item({ id: `s${n}`, tags: [`tag-${n}`], source_id: `src-${n}` }),
        n === 0 ? "like" : "open",
        100
      );
    }
    expect(Object.keys(profile.weights)).toHaveLength(TASTE.maxKeys);
    expect(profile.weights["g:tag-0"]).toBeDefined();
  });

  it("keeps at most 500 hidden stories, newest first", () => {
    let profile = EMPTY_TASTE;
    for (let n = 0; n < TASTE.maxHidden + 3; n++) {
      profile = applySignal(profile, item({ id: `h${n}` }), "hide", 100);
    }
    expect(profile.hidden).toHaveLength(TASTE.maxHidden);
    expect(profile.hidden[0]).toBe(`h${TASTE.maxHidden + 2}`);
  });
});

describe("arrangeDay", () => {
  it.each(cases.arrange)("$name", (c) => {
    const placed = arrangeDay(
      c.items.map(item),
      { interests: c.interests as InterestId[], onlyMyTopics: c.onlyMyTopics },
      c.profile as TasteProfile,
      c.day
    );
    expect(placed.map((p) => p.item.id)).toEqual(c.order);
    const reasons = Object.fromEntries(
      placed.map((p) => [p.item.id, label(p.reason)])
    );
    expect(reasons).toMatchObject(c.reasons);
  });
});

describe("arrangeBrief", () => {
  const DAY = 100;
  const none = { interests: [], onlyMyTopics: false };
  const brief = Array.from({ length: 16 }, (_, n) => {
    const id = `${n + 1}`;
    return {
      id,
      item: item({
        id,
        ...(id === "2" || id === "15" ? { category: "Agents" } : {}),
        ...(id === "12" ? { tags: ["OpenAI"] } : {}),
      }),
    };
  });
  const ids = (placed: { story: { id: string } }[]) =>
    placed.map(({ story }) => story.id);
  const today = brief.map(({ id }) => id);

  it("keeps today's order for a reader with no topics and no history", () => {
    const placed = arrangeBrief(brief, none, EMPTY_TASTE, DAY);
    expect(ids(placed)).toEqual(today);
    expect(placed.some(({ raised }) => raised)).toBe(false);
  });

  it("brings a match ranked 15th into the first 8, behind the same top three", () => {
    const placed = arrangeBrief(
      brief,
      { interests: ["agents"], onlyMyTopics: true },
      EMPTY_TASTE,
      DAY
    );
    expect(ids(placed).slice(0, 8).join()).toBe("1,2,3,15,4,5,6,7");
    expect(placed).toHaveLength(brief.length);
    expect(placed[3]).toMatchObject({
      reason: { kind: "picked", topic: "agents" },
      raised: true,
    });
    // Story 2 matches too, but everyone sees it there.
    expect(placed[1].raised).toBe(false);
  });

  it("raises what the reader opens, and says what it learned from", () => {
    let profile = EMPTY_TASTE;
    for (let n = 0; n < 6; n++) {
      profile = applySignal(
        profile,
        item({ id: `read-${n}`, tags: ["openai"] }),
        "open",
        DAY
      );
    }
    const placed = arrangeBrief(brief, none, profile, DAY);
    expect(placed[3]).toMatchObject({
      story: { id: "12" },
      reason: { kind: "learned", key: "g:openai", tier: "more" },
      raised: true,
    });
  });

  it("drops hidden stories, from the top three too", () => {
    const profile = { ...EMPTY_TASTE, hidden: ["1", "5"] };
    const placed = arrangeBrief(brief, none, profile, DAY);
    expect(ids(placed)).toEqual(today.filter((id) => id !== "1" && id !== "5"));
    expect(placed.some(({ raised }) => raised)).toBe(false);
  });

  it("keeps a story it knows nothing about in its place", () => {
    const unknown = [...brief.slice(0, 4), { id: null, item: null }];
    const placed = arrangeBrief(unknown, none, EMPTY_TASTE, DAY);
    expect(placed.map(({ story }) => story.id).at(-1)).toBeNull();
    expect(placed).toHaveLength(5);
  });
});

describe("orderDays", () => {
  const day = group([
    { id: "1" },
    { id: "2" },
    { id: "3" },
    { id: "4" },
    { id: "5", category: "Chips" },
  ]);

  it("hands back the same days when nothing is personal", () => {
    const days = [day];
    expect(
      orderDays(days, { interests: [], onlyMyTopics: true }, EMPTY_TASTE, 100)
    ).toBe(days);
  });

  it("keeps the published order for rank marks", () => {
    const [out] = orderDays(
      [day],
      { interests: ["chips"], onlyMyTopics: false },
      EMPTY_TASTE,
      100
    );
    expect(out.items.map((i) => i.id)).toEqual(["1", "2", "3", "5", "4"]);
    expect(out.rankedIds).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("drops a day the filter empties and recounts categories", () => {
    const quiet = group([{ id: "8" }], "2026-12-10");
    const out = orderDays(
      [day, quiet],
      { interests: ["chips"], onlyMyTopics: true },
      EMPTY_TASTE,
      100
    );
    expect(out.map((d) => d.date)).toEqual(["2026-12-11"]);
    expect(out[0].categoryCounts).toEqual({ Chips: 1 });
  });

  it("never drops a story for what was learned", () => {
    const sour: TasteProfile = {
      ...EMPTY_TASTE,
      weights: { "t:chips": { v: -8, day: 100 } },
    };
    const [out] = orderDays(
      [day],
      { interests: [], onlyMyTopics: false },
      sour,
      100
    );
    expect(out.items).toHaveLength(day.items.length);
  });
});

describe("the taste test", () => {
  it.each(cases.deck)("$name", (c) => {
    const days = (c.days as Partial<FeedItem>[][]).map((items, n) =>
      group(items, `2026-12-1${1 - n}`)
    );
    expect(interviewDeck(days, c.lang as Lang).map((i) => i.id)).toEqual(c.ids);
  });

  it.each(cases.interview)("$name", (c) => {
    const cards = c.cards.map((card) => ({
      item: item(card.item),
      answer: card.answer,
    })) as InterviewCard[];
    expect(interviewRead(cards)).toEqual(c.read);
    const out = applyInterview(
      EMPTY_TASTE,
      { interests: c.interests as InterestId[], onlyMyTopics: false },
      cards,
      c.kept as { more: InterestId[]; less: InterestId[] },
      c.day
    );
    expect(standing(out.profile, c.day)).toEqual(c.weights);
    expect(out.interests).toEqual(c.followed);
    expect(out.profile.interviewedDay).toBe(c.day);
    expect(out.profile.hidden).toEqual([]);
  });
});

describe("parseTaste", () => {
  it("reads back what it stored", () => {
    const profile = applySignal(EMPTY_TASTE, item({ id: "a" }), "hide", 100);
    expect(parseTaste(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
  });

  it.each([null, "x", 3, [], { version: 2 }])("treats %j as empty", (raw) => {
    expect(parseTaste(raw)).toEqual(EMPTY_TASTE);
  });

  it("drops entries that are not weights", () => {
    const out = parseTaste({
      version: 1,
      weights: {
        "t:chips": { v: 2, day: 100 },
        chips: { v: 2, day: 100 },
        "g:x": { v: "2", day: 100 },
      },
      hidden: ["a", 4],
      interviewedDay: "soon",
    });
    expect(out).toEqual({
      version: 1,
      weights: { "t:chips": { v: 2, day: 100 } },
      hidden: ["a"],
      interviewedDay: null,
    });
  });
});

it("counts days in UTC", () => {
  expect(tasteDay(Date.UTC(1970, 0, 2, 23, 59))).toBe(1);
});
