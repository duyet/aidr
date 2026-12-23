import { describe, expect, it } from "vitest";
import { listWeekEditions } from "./week-queries";

const reader = (all: () => Promise<unknown>) =>
  ({ prepare: () => ({ all }) }) as unknown as Parameters<
    typeof listWeekEditions
  >[0];

describe("listWeekEditions", () => {
  it("rejects when the D1 read fails", async () => {
    const db = reader(async () => {
      throw new Error("D1_ERROR: Network connection lost.");
    });
    await expect(listWeekEditions(db)).rejects.toThrow("D1_ERROR");
  });

  it("resolves an empty list when there is no edition yet", async () => {
    await expect(
      listWeekEditions(reader(async () => ({ results: [] })))
    ).resolves.toEqual([]);
  });
});

describe("listWeekEditions top stories", () => {
  it("adds the leading stories to the newest issue only", async () => {
    const item = (id: string, title: string) => ({
      id,
      title,
      title_vi: null,
      image_url: null,
      tags: [],
      url: "https://x.test",
    });
    const rows = [
      {
        week: "2026-W51",
        issue: 2,
        start_date: "a",
        end_date: "b",
        intro_en: null,
        intro_vi: null,
        item_ids: '["i1","i2"]',
        stories: 2,
      },
      {
        week: "2026-W50",
        issue: 1,
        start_date: "a",
        end_date: "b",
        intro_en: null,
        intro_vi: null,
        item_ids: '["i3"]',
        stories: 1,
      },
    ];
    const stmt = (result: unknown) => {
      const s: any = {
        bind: () => s,
        all: async () => result,
        first: async () => ({
          stories_en: '[{"item_id":"i1","text":"one"}]',
          stories_vi: "[]",
        }),
      };
      return s;
    };
    const db: any = {
      prepare: (sql: string) =>
        stmt(
          sql.includes("item_ids")
            ? { results: rows }
            : {
                results: [item("i1", "T1"), item("i2", "T2"), item("i3", "T3")],
              }
        ),
      batch: async () => [
        { results: [item("i1", "T1"), item("i2", "T2"), item("i3", "T3")] },
      ],
    };
    const out = await listWeekEditions(db);
    expect(out[0].top).toBeDefined();
    expect(out[0].top?.[0]?.text_en).toBe("one");
    expect(out[1].top).toBeUndefined();
  });
});
