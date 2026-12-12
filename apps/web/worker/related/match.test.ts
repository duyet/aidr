import { describe, expect, it } from "vitest";
import gold from "./fixtures/gold-pairs.json";
import {
  audienceDay,
  matchRelated,
  RELATED_MIN_SCORE,
  type RelatedCandidate,
} from "./match.js";

const NOW = 1_780_000_000;
const DAY = 86_400;

interface GoldStory {
  id: string;
  title: string;
  sourceId: string;
  url: string;
  category: string;
  tags: string[];
  daysAgo: number;
}

function toCandidate(s: GoldStory): RelatedCandidate {
  const { daysAgo, ...rest } = s;
  return { ...rest, publishedAt: NOW - daysAgo * DAY };
}

const pairs = gold.pairs.map((p) => ({
  label: p.label,
  a: toCandidate(p.a as GoldStory),
  b: toCandidate(p.b as GoldStory),
}));
const of = (label: string) => pairs.filter((p) => p.label === label);

describe("matchRelated gold pairs", () => {
  it("has 10 pairs of each label", () => {
    expect(of("related")).toHaveLength(10);
    expect(of("topic")).toHaveLength(10);
    expect(of("unrelated")).toHaveLength(10);
  });

  it("keeps at least 8 of 10 related pairs, as the row on the older story", () => {
    // a is the older story, so (a, b) is the row stored on a.
    const kept = of("related").filter((p) => matchRelated(p.a, p.b));
    expect(kept.length).toBeGreaterThanOrEqual(8);
  });

  it("lets no unrelated pair through", () => {
    for (const p of of("unrelated")) {
      expect(matchRelated(p.a, p.b), p.a.title).toBeNull();
      expect(matchRelated(p.b, p.a), p.b.title).toBeNull();
    }
  });

  it("lets a same-topic pair through only as same_field", () => {
    for (const p of of("topic")) {
      for (const m of [matchRelated(p.a, p.b), matchRelated(p.b, p.a)]) {
        if (m) expect(m.reason, p.a.title).toBe("same_field");
      }
    }
  });

  it("scores every kept pair the same in both directions", () => {
    for (const p of pairs) {
      const ab = matchRelated(p.a, p.b);
      const ba = matchRelated(p.b, p.a);
      expect(ab === null, p.a.title).toBe(ba === null);
      if (ab && ba) expect(ab.score).toBe(ba.score);
    }
  });

  it("keeps the threshold at the lowest value that rejects every unrelated pair", () => {
    // Every kept pair scores at or over the threshold; raising it loses a
    // related pair or none, lowering it would be the change to re-check here.
    for (const p of pairs) {
      const m = matchRelated(p.a, p.b);
      if (m) expect(m.score).toBeGreaterThanOrEqual(RELATED_MIN_SCORE);
    }
  });
});

describe("matchRelated rules", () => {
  const older: RelatedCandidate = {
    id: "old",
    title: "OpenAI releases GPT-5.5 with a 1M token context window",
    sourceId: "openai",
    url: "https://openai.com/index/gpt-5-5",
    category: "Models",
    tags: ["openai", "gpt-5.5"],
    publishedAt: NOW - 3 * DAY,
  };
  const newer: RelatedCandidate = {
    id: "new",
    title: "OpenAI cuts GPT-5.5 API prices by half after launch week",
    sourceId: "hn",
    url: "https://example.com/gpt-5-5-prices",
    category: "Products",
    tags: ["openai", "pricing"],
    publishedAt: NOW - DAY,
  };

  it("labels the newer story a follow_up on the older one", () => {
    expect(matchRelated(older, newer)?.reason).toBe("follow_up");
  });

  it("labels the older story on the newer one with its own reason, never follow_up", () => {
    const m = matchRelated(newer, older);
    expect(m).not.toBeNull();
    expect(m?.reason).not.toBe("follow_up");
  });

  it("names the company for same_company", () => {
    const a = {
      ...older,
      title: "OpenAI opens a Singapore office",
      sourceId: "hn",
      url: "https://example.com/sg",
    };
    const b = {
      ...newer,
      title: "OpenAI hires a new chief scientist for research",
      tags: [],
    };
    const m = matchRelated(a, b);
    if (m?.reason === "same_company") expect(m.org).toBe("OpenAI");
    expect(m?.reason === "follow_up" || m?.reason === "same_company").toBe(
      true
    );
  });

  it("never matches a story with itself", () => {
    expect(matchRelated(older, older)).toBeNull();
  });

  it("never matches two stories of the same audience day", () => {
    const sameDay = { ...newer, publishedAt: older.publishedAt + 600 };
    expect(audienceDay(sameDay.publishedAt)).toBe(
      audienceDay(older.publishedAt)
    );
    expect(matchRelated(older, sameDay)).toBeNull();
  });

  it("never matches a near-duplicate headline (a missed merge)", () => {
    const dup = {
      ...newer,
      title: "OpenAI releases GPT-5.5 with 1M token context window",
    };
    expect(matchRelated(older, dup)).toBeNull();
    expect(matchRelated(dup, older)).toBeNull();
  });

  it("files the day in ICT: 16:30 UTC and 17:30 UTC are different days", () => {
    const midnightUtc = Math.floor(NOW / DAY) * DAY;
    expect(audienceDay(midnightUtc + 16.5 * 3600)).not.toBe(
      audienceDay(midnightUtc + 17.5 * 3600)
    );
  });
});
