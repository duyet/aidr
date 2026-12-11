/**
 * A filtered changelog link is shared as a URL, so the URL must round-trip.
 */
import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTERS,
  facets,
  matchesFilters,
  parseFilters,
  toggleFilter,
  writeFilters,
} from "./filter";
import type { ChangelogEntry } from "./types";

const entry = (over: Partial<ChangelogEntry>): ChangelogEntry => ({
  id: "x",
  date: "2026-12-01",
  product: "ios",
  stage: "new",
  title: "iPhone app 0.1.2",
  text: "",
  items: [{ stage: "new", en: "Swipe between stories." }],
  images: [],
  topics: ["search"],
  models: [],
  ...over,
});

describe("filters in the URL", () => {
  it("round-trips and leaves other params alone", () => {
    const filters = parseFilters(
      "?lang=vi&q=tim+kiem&product=ios,website&stage=new"
    );
    expect(filters).toEqual({
      q: "tim kiem",
      stage: ["new"],
      product: ["ios", "website"],
      topic: [],
      model: [],
    });
    const params = new URLSearchParams("lang=vi&topic=old");
    writeFilters(params, filters);
    expect(params.get("lang")).toBe("vi");
    expect(params.has("topic")).toBe(false);
    expect(parseFilters(`?${params.toString()}`)).toEqual(filters);
  });
});

describe("matchesFilters", () => {
  it("matches any value inside a group and every group", () => {
    const e = entry({});
    const f = { ...EMPTY_FILTERS, product: ["website", "ios"] };
    expect(matchesFilters(e, f)).toBe(true);
    expect(matchesFilters(e, { ...f, stage: ["fixed"] })).toBe(false);
    expect(matchesFilters(e, { ...f, topic: ["search"] })).toBe(true);
  });

  it("finds every word, ignoring case and accents", () => {
    const e = entry({ items: [{ stage: "new", en: "Swipe to a café." }] });
    expect(matchesFilters(e, { ...EMPTY_FILTERS, q: "CAFE swipe" })).toBe(true);
    expect(matchesFilters(e, { ...EMPTY_FILTERS, q: "cafe tap" })).toBe(false);
  });

  it("toggles a value on and off", () => {
    const on = toggleFilter(EMPTY_FILTERS, "product", "ios");
    expect(on.product).toEqual(["ios"]);
    expect(toggleFilter(on, "product", "ios").product).toEqual([]);
  });
});

describe("facets", () => {
  it("drops options and groups with no entry", () => {
    const groups = facets([entry({}), entry({ id: "y", product: "website" })]);
    expect(groups.map((g) => g.group)).toEqual(["stage", "product", "topic"]);
    expect(groups[1].options).toEqual([
      { value: "website", count: 1 },
      { value: "ios", count: 1 },
    ]);
  });
});
