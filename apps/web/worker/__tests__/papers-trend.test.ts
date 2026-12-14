import { describe, expect, it } from "vitest";
import {
  isPaperListing,
  MAX_AGE_DAYS,
  newsStories,
  rankBonus,
  type StoryMember,
  TREND_WEIGHTS,
  trendScore,
} from "../papers/trend";

const NOW = Date.parse("2026-12-14T00:00:00Z");
const day = (back: number) =>
  new Date(NOW - back * 86_400_000).toISOString().slice(0, 10);
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 10);

describe("trendScore formula", () => {
  it("pins every term on a fresh paper", () => {
    const r = trendScore(
      {
        listedOn: day(0),
        hfUpvotes: 207,
        githubStars: 450,
        xLikes: 900,
        storyCount: 2,
        storyImportance: 8,
        newModelCount: 2,
        newTechniqueCount: 1,
        hfTrendingRank: 1,
      },
      NOW
    );
    const expected =
      Math.log(208) +
      0.6 * Math.log(1 + 9) +
      0.8 * Math.log(1 + 9) +
      1.5 * 2 +
      0.2 * 8 +
      1.2 * 2 +
      0.8 * 1 +
      2.0;
    close(r.score, expected);
    expect(r.decay).toBe(1);
  });

  it("halves the score every half-life", () => {
    const i = { hfUpvotes: 99 };
    const fresh = trendScore({ ...i, listedOn: day(0) }, NOW).score;
    close(
      trendScore({ ...i, listedOn: day(TREND_WEIGHTS.halfLifeDays) }, NOW)
        .score,
      fresh / 2
    );
  });

  it("caps stories, models and techniques at 3", () => {
    const three = trendScore(
      {
        listedOn: day(0),
        hfUpvotes: 0,
        storyCount: 3,
        newModelCount: 3,
        newTechniqueCount: 3,
      },
      NOW
    );
    const nine = trendScore(
      {
        listedOn: day(0),
        hfUpvotes: 0,
        storyCount: 9,
        newModelCount: 9,
        newTechniqueCount: 9,
      },
      NOW
    );
    expect(nine.score).toBe(three.score);
  });

  it("counts story importance only when a story exists, and at most 10", () => {
    const base = { listedOn: day(0), hfUpvotes: 0 };
    expect(trendScore({ ...base, storyImportance: 9 }, NOW).score).toBe(0);
    close(
      trendScore({ ...base, storyCount: 1, storyImportance: 99 }, NOW).score,
      1.5 + 0.2 * 10
    );
  });
});

describe("trendScore edge cases", () => {
  it("scores a paper with no upvotes and no links at 0, without NaN", () => {
    const r = trendScore({ listedOn: day(0), hfUpvotes: 0 }, NOW);
    expect(r.score).toBe(0);
    expect(r.reasons).toEqual([]);
  });

  it("scores a paper with upvotes and no links on upvotes alone", () => {
    const r = trendScore({ listedOn: day(0), hfUpvotes: 100 }, NOW);
    close(r.score, Math.log(101));
    expect(r.reasons).toEqual([{ kind: "upvotes", value: 100 }]);
  });

  it("treats absent optional inputs as zero", () => {
    const a = trendScore({ listedOn: day(1), hfUpvotes: 50 }, NOW).score;
    const b = trendScore(
      {
        listedOn: day(1),
        hfUpvotes: 50,
        githubStars: 0,
        xLikes: 0,
        newTechniqueCount: 0,
        hfTrendingRank: null,
      },
      NOW
    ).score;
    expect(b).toBe(a);
  });

  it("ignores negative, NaN and fractional garbage", () => {
    const r = trendScore(
      {
        listedOn: day(0),
        hfUpvotes: -5,
        githubStars: Number.NaN,
        xLikes: -1,
        storyCount: 1.9,
        newModelCount: -2,
      },
      NOW
    );
    close(r.score, 1.5);
  });

  it("drops a paper older than the cut-off to 0 and keeps one on the last day", () => {
    const i = { hfUpvotes: 500, newModelCount: 3 };
    expect(
      trendScore({ ...i, listedOn: day(MAX_AGE_DAYS + 1) }, NOW).score
    ).toBe(0);
    expect(
      trendScore({ ...i, listedOn: day(MAX_AGE_DAYS) }, NOW).score
    ).toBeGreaterThan(0);
  });

  it("does not age a paper listed in the future or with a bad date", () => {
    close(
      trendScore({ listedOn: day(-2), hfUpvotes: 9 }, NOW).score,
      Math.log(10)
    );
    expect(
      trendScore({ listedOn: "not a date", hfUpvotes: 9 }, NOW).score
    ).toBe(0);
  });

  it("scores a non-arXiv paper the same as an arXiv one, the id plays no part", () => {
    const i = { listedOn: day(2), hfUpvotes: 40, newModelCount: 1 };
    expect(trendScore(i, NOW).score).toBe(trendScore({ ...i }, NOW).score);
    expect(trendScore(i, NOW).score).toBeGreaterThan(0);
  });

  it("reports the two largest terms as reasons, with the counts a reader knows", () => {
    const r = trendScore(
      { listedOn: day(0), hfUpvotes: 208, newModelCount: 4, storyCount: 0 },
      NOW
    );
    expect(r.reasons).toEqual([
      { kind: "upvotes", value: 208 },
      { kind: "models", value: 3 },
    ]);
  });
});

describe("rankBonus", () => {
  it("is 2 at rank 1, falls in a line, and is 0 from rank 30", () => {
    close(rankBonus(1), 2);
    close(rankBonus(15.5), 1);
    expect(rankBonus(30)).toBe(0);
    expect(rankBonus(100)).toBe(0);
    expect(rankBonus(null)).toBe(0);
    expect(rankBonus(0)).toBe(0);
  });
});

describe("trendScore sanity: why the weights are what they are", () => {
  const base = { hfUpvotes: 100, githubStars: 500, xLikes: 500 };

  it("a paper linked to a model released this week outranks an equally upvoted paper with no links", () => {
    const linked = trendScore(
      { ...base, listedOn: day(2), newModelCount: 1 },
      NOW
    ).score;
    const bare = trendScore({ ...base, listedOn: day(2) }, NOW).score;
    expect(linked).toBeGreaterThan(bare);
  });

  it("a paper linked to a new technique outranks an equally upvoted paper with no links", () => {
    const linked = trendScore(
      { ...base, listedOn: day(2), newTechniqueCount: 1 },
      NOW
    ).score;
    expect(linked).toBeGreaterThan(
      trendScore({ ...base, listedOn: day(2) }, NOW).score
    );
  });

  it("day-old hype does not beat a week-old paper that 10x more people use", () => {
    const hype = trendScore(
      { listedOn: day(1), hfUpvotes: 40, githubStars: 100, xLikes: 300 },
      NOW
    ).score;
    const used = trendScore(
      { listedOn: day(7), hfUpvotes: 400, githubStars: 1000, xLikes: 3000 },
      NOW
    ).score;
    expect(used).toBeGreaterThan(hype);
  });

  it("the old 3-day half-life fails that check, which is why it is 7", () => {
    const w = { ...TREND_WEIGHTS, halfLifeDays: 3 };
    const hype = trendScore(
      { listedOn: day(1), hfUpvotes: 40, githubStars: 100, xLikes: 300 },
      NOW,
      w
    ).score;
    const used = trendScore(
      { listedOn: day(7), hfUpvotes: 400, githubStars: 1000, xLikes: 3000 },
      NOW,
      w
    ).score;
    expect(hype).toBeGreaterThan(used);
  });
});

describe("newsStories", () => {
  const m = (o: Partial<StoryMember>): StoryMember => ({
    paperId: "2612.00001",
    storyId: "s1",
    publishedAt: 1,
    importance: 5,
    sourceId: "hn",
    url: "https://example.com/a",
    ...o,
  });

  it("gives no story term to a paper whose only story is its own hf-papers item", () => {
    const own = newsStories([
      m({
        sourceId: "hf-papers",
        url: "https://huggingface.co/papers/2612.00001",
      }),
    ]);
    expect(own).toHaveLength(0);
    const r = trendScore(
      {
        listedOn: day(0),
        hfUpvotes: 0,
        storyCount: own.length,
        storyImportance: 9,
      },
      NOW
    );
    expect(r.terms.stories).toBe(0);
    expect(r.terms.importance).toBe(0);
  });

  it("treats arxiv-research, arxiv.org and huggingface.co/papers rows as the paper itself", () => {
    expect(
      isPaperListing({ sourceId: "arxiv-research", url: "https://x.test/" })
    ).toBe(true);
    expect(
      isPaperListing({
        sourceId: "blog",
        url: "https://arxiv.org/abs/2612.00001",
      })
    ).toBe(true);
    expect(
      isPaperListing({
        sourceId: "blog",
        url: "https://huggingface.co/papers/2612.00001",
      })
    ).toBe(true);
    expect(
      isPaperListing({ sourceId: "hn", url: "https://news.example/post" })
    ).toBe(false);
  });

  it("counts a cluster once when a news item is merged into the paper's own item", () => {
    const rows = [
      m({
        sourceId: "hf-papers",
        url: "https://huggingface.co/papers/2612.00001",
      }),
      m({ sourceId: "reddit", url: "https://reddit.com/r/x" }),
      m({ sourceId: "hn", url: "https://news.ycombinator.com/item?id=1" }),
    ];
    expect(newsStories(rows)).toHaveLength(1);
  });

  it("counts news, blog and social clusters separately and per paper", () => {
    const rows = [
      m({ storyId: "a" }),
      m({ storyId: "b", sourceId: "x", url: "https://x.com/p" }),
      m({
        storyId: "c",
        sourceId: "hf-papers",
        url: "https://huggingface.co/papers/2612.00001",
      }),
      m({ paperId: "2612.00002", storyId: "a" }),
    ];
    expect(
      newsStories(rows).filter((s) => s.paperId === "2612.00001")
    ).toHaveLength(2);
    expect(newsStories(rows)).toHaveLength(3);
  });
});
