import { describe, expect, it } from "vitest";
import type { FullFeedItem, Lang } from "../lib/types";
import { buildOpenWeekEdition, loadWeekEdition } from "../lib/week-open";
import { Route } from "./week.$week";

const NOW = Date.parse("2026-11-11T05:00:00Z");

const item = (
  id: string,
  importance: number,
  extra: Partial<FullFeedItem> = {}
): FullFeedItem & { llm_importance: number } => ({
  ...({} as FullFeedItem),
  llm_importance: importance,
  id,
  url: `https://example.com/${id}`,
  title: `Story ${id}`,
  title_vi: `Tin mới ${id}`,
  summary: null,
  summary_vi: null,
  category: "Tools",
  published_at: Math.floor(NOW / 1000) - 3 * 86_400,
  points: 0,
  comments: 0,
  rank_score: 0,
  source_id: "hn",
  tags: [],
  sources: [],
  llm_tokens: 0,
  source_lang: "en",
  image_url: null,
  ...extra,
});

const CANDIDATES = [
  item("aaaaaaaa11111111", 90),
  item("bbbbbbbb22222222", 70),
  item("cccccccc33333333", 50),
];

function fakeDb(
  candidates: Record<string, unknown>[],
  items: Record<string, unknown>[]
) {
  return {
    prepare: (sql: string) => {
      const stmt = {
        bind: () => stmt,
        all: async () => {
          if (sql.includes("llm_importance DESC"))
            return { results: candidates };
          if (sql.includes("json_each")) return { results: items };
          if (sql.includes("tldr_snapshots")) return { results: [] };
          return { results: [] };
        },
        first: async () => null,
        batch: async () => [],
      };
      return stmt;
    },
    batch: async () => [],
  } as unknown as D1Database;
}

const CANDIDATE_ROWS = CANDIDATES.map((c) => ({
  id: c.id,
  source_id: c.source_id,
  title: c.title,
  title_vi: c.title_vi,
  summary: c.summary,
  category: c.category,
  llm_importance: c.llm_importance ?? 0,
  llm_quality: null,
  points: c.points ?? 0,
  comments: c.comments ?? 0,
  signal_url: null,
  merged_members: null,
  vote_net: 0,
}));

describe("buildOpenWeekEdition", () => {
  it("ranks the week-so-far with the closed-week scoring, no model copy", async () => {
    const edition = await buildOpenWeekEdition(
      fakeDb(
        CANDIDATE_ROWS,
        CANDIDATES as unknown as Record<string, unknown>[]
      ),
      "2026-W46",
      NOW
    );
    expect(edition?.provisional).toBe(true);
    expect(edition?.week).toBe("2026-W46");
    expect(edition?.issue).toBe(7);
    expect(edition?.intro_en).toBeNull();
    expect(edition?.intro_vi).toBeNull();
    expect(edition?.stories.map((s) => s.item.id)).toEqual([
      "aaaaaaaa11111111",
      "bbbbbbbb22222222",
      "cccccccc33333333",
    ]);
    expect(edition?.stories[0].text_en).toBe("Story aaaaaaaa11111111");
    expect(edition?.stories[0].text_vi).toBe("Tin mới aaaaaaaa11111111");
    expect(edition?.stories[1].rank).toBe(2);
    expect(edition?.nextWeek).toBeNull();
    expect(edition?.prevWeek).toBe("2026-W45");
  });

  it("drops stories with no Vietnamese line from the VI column", async () => {
    const rows = [{ ...CANDIDATE_ROWS[0], title_vi: null }, CANDIDATE_ROWS[1]];
    const items = [item("aaaaaaaa11111111", 90), item("bbbbbbbb22222222", 70)];
    const edition = await buildOpenWeekEdition(
      fakeDb(rows, items as unknown as Record<string, unknown>[]),
      "2026-W46",
      NOW
    );
    expect(edition?.stories.map((s) => s.text_en)).toEqual([
      "Story aaaaaaaa11111111",
      "Story bbbbbbbb22222222",
    ]);
    expect(edition?.stories[0].text_vi).toBeNull();
    expect(edition?.stories[1].text_vi).toBe("Tin mới bbbbbbbb22222222");
  });

  it("is null for a week that is neither in progress nor the one just closed", async () => {
    const edition = await buildOpenWeekEdition(
      fakeDb(
        CANDIDATE_ROWS,
        CANDIDATES as unknown as Record<string, unknown>[]
      ),
      "2026-W44",
      NOW
    );
    expect(edition).toBeNull();
  });

  it("is null when the week has no stories yet", async () => {
    const edition = await buildOpenWeekEdition(fakeDb([], []), "2026-W46", NOW);
    expect(edition).toBeNull();
  });
});

// 2026-12-13T17:07Z is Monday 00:07 in Ho Chi Minh: W50 has closed, its
// snapshot lands about 15 minutes later, and W51 has no stories yet.
const GAP = Date.parse("2026-12-13T17:07:00Z");

function gapDb(stored: Record<string, unknown>[] = []) {
  const windows: unknown[][] = [];
  const db = {
    prepare: (sql: string) => {
      let args: unknown[] = [];
      const stmt = {
        bind: (...bound: unknown[]) => {
          args = bound;
          return stmt;
        },
        all: async () => {
          if (sql.includes("tldr_snapshots")) {
            windows.push(args);
            return { results: [] };
          }
          if (sql.includes("llm_importance DESC"))
            return { results: CANDIDATE_ROWS };
          if (sql.includes("json_each"))
            return {
              results: CANDIDATES as unknown as Record<string, unknown>[],
            };
          return { results: stored };
        },
      };
      return stmt;
    },
    batch: async () => [{ results: stored }, { results: [] }, { results: [] }],
  } as unknown as D1Database;
  return { db, windows };
}

describe("loadWeekEdition across the Monday gap", () => {
  it("serves the week that just closed as a provisional edition over its full days", async () => {
    const { db, windows } = gapDb();
    const load = await loadWeekEdition(db, "2026-W50", GAP);
    expect(load?.stored).toBe(false);
    expect(load?.edition.provisional).toBe(true);
    expect(load?.edition.week).toBe("2026-W50");
    expect(load?.edition.issue).toBe(11);
    expect(load?.edition.start_date).toBe("2026-12-07");
    expect(load?.edition.end_date).toBe("2026-12-13");
    expect(load?.edition.stories.length).toBe(3);
    expect(load?.edition.prevWeek).toBe("2026-W49");
    expect(load?.edition.nextWeek).toBeNull();
    expect(windows[0]).toEqual(["2026-12-07", "2026-12-13"]);
  });

  it("keeps a missing older week a 404", async () => {
    const { db } = gapDb();
    expect(await loadWeekEdition(db, "2026-W49", GAP)).toBeNull();
  });

  it("leaves the open week on its week-so-far window", async () => {
    const { db, windows } = gapDb();
    const load = await loadWeekEdition(db, "2026-W51", GAP);
    expect(load?.edition.provisional).toBe(true);
    expect(load?.edition.start_date).toBe("2026-12-14");
    expect(windows[0]).toEqual(["2026-12-14", "2026-12-14"]);
    expect(load?.edition.prevWeek).toBe("2026-W50");
  });

  it("prefers the stored snapshot once the weekly step has written it", async () => {
    const { db } = gapDb([
      {
        week: "2026-W50",
        issue: 11,
        start_date: "2026-12-07",
        end_date: "2026-12-13",
        item_ids: "[]",
        intro_en: "Intro",
        intro_vi: null,
        stories_en: "[]",
        stories_vi: "[]",
        updated_at: GAP,
      },
    ]);
    const load = await loadWeekEdition(db, "2026-W50", GAP + 16 * 60_000);
    expect(load?.stored).toBe(true);
    expect(load?.edition.provisional).toBeUndefined();
  });
});

type HeadersFn = (ctx: {
  loaderData: unknown;
  match: { context: { lang: Lang }; search: Record<string, string> };
}) => Record<string, string>;

describe("week route headers for a provisional edition", () => {
  const match = {
    context: { lang: "en" } as { lang: Lang },
    search: { lang: "en" },
  };
  const headers = Route.options.headers as unknown as HeadersFn;
  const openEdition = {
    kind: "week" as const,
    edition: {
      week: "2026-W46",
      issue: 7,
      start_date: "2026-11-09",
      end_date: "2026-11-15",
      intro_en: null,
      intro_vi: null,
      stories: [],
      prevWeek: "2026-W45",
      nextWeek: null,
      updated_at: NOW,
      provisional: true as const,
    },
  };

  it("caches a provisional edition for minutes, not days", () => {
    const out = headers({ loaderData: openEdition, match });
    expect(out["Cache-Control"]).toContain("max-age=60");
    expect(out["Cache-Control"]).not.toContain("max-age=60, s-maxage=3600");
  });
});
