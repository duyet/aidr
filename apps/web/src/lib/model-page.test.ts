import { describe, expect, it } from "vitest";
import { modelPageEntry, modelPageStories } from "./model-page";
import type { ModelReleaseRow } from "./model-releases";

const AT = Date.parse("2026-12-20T05:00:00Z") / 1000;
const DAY = 86_400;

function row(over: Partial<ModelReleaseRow> = {}): ModelReleaseRow {
  return {
    key: "hf:lab/nova-9",
    name: "Nova 9",
    family: "Nova 9",
    org: "Lab",
    released_at: AT,
    params: 7e9,
    description: null,
    price_in_per_m: null,
    context_tokens: null,
    story_id: null,
    story_title: null,
    ...over,
  } as ModelReleaseRow;
}

const indexable = (
  rows: ModelReleaseRow[],
  stories: Parameters<typeof modelPageStories>[0] = [],
  scored: string[] = []
) => modelPageEntry(rows, new Set(scored), modelPageStories(stories)).indexable;

describe("modelPageEntry", () => {
  it("does not index a page that holds only what the listing prints", () => {
    expect(indexable([row()])).toBe(false);
    expect(indexable([row({ price_in_per_m: 1 })])).toBe(false);
    expect(indexable([row({ context_tokens: 128_000 })])).toBe(false);
  });

  it("indexes a page with a score, a description, or price and context", () => {
    expect(indexable([row()], [], ["hf:lab/nova-9"])).toBe(true);
    expect(indexable([row({ description: "A chat model." })])).toBe(true);
    expect(
      indexable([row({ price_in_per_m: 1, context_tokens: 128_000 })])
    ).toBe(true);
  });

  it("counts a story only when it names the model near its release", () => {
    const story = (title: string, published_at: number) =>
      indexable([row()], [{ title, published_at }]);
    expect(story("Lab ships Nova 9", AT + DAY)).toBe(true);
    expect(story("Lab ships nova-9", AT + DAY)).toBe(true);
    expect(story("Lab ships Nova 90", AT + DAY)).toBe(false);
    expect(story("Lab ships Nova 9", AT + 30 * DAY)).toBe(false);
    expect(story("Lab teases Nova 9", AT - 30 * DAY)).toBe(false);
  });
});
