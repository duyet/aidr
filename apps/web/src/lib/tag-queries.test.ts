import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { loadTags, parseTagDays } from "./tag-queries";
import { tagVelocity } from "./trends";

const NOW = Date.parse("2026-12-14T12:00:00Z") / 1000;
const HOUR = 3600;

function db() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    "CREATE TABLE items (id TEXT PRIMARY KEY, status TEXT NOT NULL, fetched_at INTEGER NOT NULL)"
  );
  raw.exec(
    readFileSync(
      new URL("../../migrations/0106_item_tags.sql", import.meta.url),
      "utf8"
    )
  );
  const story = (
    id: string,
    agoHours: number,
    status: string,
    tags: [string, string][]
  ) => {
    const at = NOW - agoHours * HOUR;
    raw.prepare("INSERT INTO items VALUES (?, ?, ?)").run(id, status, at);
    for (const [facet, value] of tags) {
      raw
        .prepare("INSERT INTO item_tags VALUES (?, ?, ?, 'rule', 1, ?)")
        .run(id, facet, value, new Date(at * 1000).toISOString().slice(0, 10));
    }
  };
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    all: async () => ({ results: raw.prepare(sql).all(...(args as never[])) }),
  });
  const reader = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: { all: () => Promise<unknown> }[]) =>
      Promise.all(list.map((s) => s.all())),
  } as never;
  return { story, reader };
}

describe("loadTags", () => {
  it("counts published stories per facet value with labels in the asked language", async () => {
    const { story, reader } = db();
    story("a", 2, "published", [
      ["kind", "release"],
      ["entity", "openai"],
    ]);
    story("b", 30, "published", [["kind", "release"]]);
    story("c", 3, "merged", [["kind", "release"]]);
    const vi = await loadTags(reader, { days: 7, lang: "vi", nowSec: NOW });
    expect(vi.facets.kind).toEqual([
      { value: "release", label: "Ra mắt", count: 2 },
    ]);
    expect(vi.facets.entity).toEqual([
      { value: "openai", label: "OpenAI", count: 1 },
    ]);
    const en = await loadTags(reader, { days: 7, lang: "en", nowSec: NOW });
    expect(en.facets.kind[0].label).toBe("Release");
  });

  it("lists an entity that spikes today and leaves out one that is steady", async () => {
    const { story, reader } = db();
    for (let i = 0; i < 4; i++)
      story(`new${i}`, 1 + i, "published", [["entity", "deepseek"]]);
    for (let d = 1; d <= 7; d++) {
      for (let i = 0; i < 3; i++)
        story(`old${d}-${i}`, 24 * d + 2 + i, "published", [
          ["entity", "nvidia"],
        ]);
    }
    for (let i = 0; i < 3; i++)
      story(`now${i}`, 2 + i, "published", [["entity", "nvidia"]]);
    const { trending } = await loadTags(reader, {
      days: 7,
      lang: "en",
      nowSec: NOW,
    });
    expect(trending.map((t) => t.value)).toEqual(["deepseek"]);
    expect(trending[0]).toMatchObject({ last24h: 4, prior7d: 0, velocity: 5 });
  });
});

describe("tagVelocity", () => {
  it("needs three stories in the last day to trend", () => {
    expect(
      tagVelocity([{ facet: "entity", value: "x", last24h: 2, prior7d: 0 }])
    ).toEqual([]);
  });
});

describe("parseTagDays", () => {
  it("clamps to 1..30 and defaults to 7", () => {
    expect([
      parseTagDays(null),
      parseTagDays("0"),
      parseTagDays("99"),
      parseTagDays("14"),
    ]).toEqual([7, 1, 30, 14]);
  });
});
