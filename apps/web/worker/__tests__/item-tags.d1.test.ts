import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { FacetTag } from "../../src/lib/tag-facets.js";
import { ingestDay, itemTagStatements } from "../item-tags.js";

function d1() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(
    readFileSync(
      new URL("../../migrations/0106_item_tags.sql", import.meta.url),
      "utf8"
    )
  );
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    run: async () => raw.prepare(sql).run(...(args as never[])),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
  } as unknown as D1Database;
  const write = async (tags: FacetTag[], day = "2026-12-14") => {
    let changes = 0;
    for (const s of itemTagStatements(db, "item-1", day, tags)) {
      changes += Number(
        ((await s.run()) as unknown as { changes: number }).changes
      );
    }
    return changes;
  };
  const rows = () =>
    raw
      .prepare(
        "SELECT facet, value, source, confidence, day FROM item_tags ORDER BY facet, value"
      )
      .all();
  return { write, rows };
}

const tags: FacetTag[] = [
  { facet: "entity", value: "openai", source: "registry", confidence: 1 },
  { facet: "kind", value: "release", source: "rule", confidence: 1 },
  { facet: "modality", value: "code", source: "scorer", confidence: 0.72 },
];

describe("itemTagStatements", () => {
  it("writes the rows once and changes 0 rows on a rerun", async () => {
    const db = d1();
    expect(await db.write(tags)).toBe(3);
    expect(await db.write(tags)).toBe(0);
    expect(db.rows()).toHaveLength(3);
  });

  it("removes a value the story lost and updates one whose source changed", async () => {
    const db = d1();
    await db.write(tags);
    const next: FacetTag[] = [
      tags[0],
      { facet: "kind", value: "release", source: "scorer", confidence: 0.9 },
    ];
    expect(await db.write(next)).toBe(2);
    expect(db.rows()).toEqual([
      {
        facet: "entity",
        value: "openai",
        source: "registry",
        confidence: 1,
        day: "2026-12-14",
      },
      {
        facet: "kind",
        value: "release",
        source: "scorer",
        confidence: 0.9,
        day: "2026-12-14",
      },
    ]);
    expect(await db.write(next)).toBe(0);
  });

  it("refuses a facet outside the vocabulary", async () => {
    const db = d1();
    await expect(
      db.write([
        { facet: "mood" as never, value: "x", source: "rule", confidence: 1 },
      ])
    ).rejects.toThrow(/CHECK/);
  });
});

describe("ingestDay", () => {
  it("is the UTC day of fetched_at", () => {
    expect(ingestDay(Date.parse("2026-12-14T23:59:00Z") / 1000)).toBe(
      "2026-12-14"
    );
  });
});
