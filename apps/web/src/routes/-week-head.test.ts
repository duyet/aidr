import { describe, expect, it, vi } from "vitest";
import type { HeadLink } from "../lib/seo";
import { SITE_OG_IMAGE_URL } from "../lib/site";
import type { FeedItem, Lang } from "../lib/types";
import type { WeekEdition } from "../lib/week-model";
import { Route } from "./week.$week";

vi.mock("../lib/route-search", async (load) => ({
  ...(await load<typeof import("../lib/route-search")>()),
  getRouteSearch: () => new URLSearchParams(),
}));

const baseItem: FeedItem = {
  id: "aaaaaaaa11111111",
  url: "https://example.com/a",
  title: "A story",
  title_vi: null,
  summary: null,
  summary_vi: null,
  category: "Tools",
  published_at: 1_791_000_000,
  points: 0,
  comments: 0,
  rank_score: 0,
  source_id: "hn",
  tags: [],
  sources: [],
  llm_tokens: 0,
  source_lang: "en",
  image_url: null,
};
const item: FeedItem = baseItem;

function edition(textVi: string | null): WeekEdition {
  return {
    week: "2026-W41",
    issue: 2,
    start_date: "2026-10-05",
    end_date: "2026-10-11",
    intro_en: "The week in AI.",
    intro_vi: textVi ? "Tuần AI." : null,
    stories: [{ rank: 1, item, text_en: "A line.", text_vi: textVi }],
    prevWeek: null,
    nextWeek: null,
    updated_at: 1_791_738_219_644,
  };
}

type HeadMeta = Record<string, string>;
type HeadFn = (ctx: {
  loaderData: { kind: "week"; edition: WeekEdition };
  match: {
    context: { lang: Lang };
    search: Record<string, string>;
    pathname: string;
    status: string;
  };
}) => {
  links: HeadLink[];
  meta?: HeadMeta[];
  jsonLd?: Record<string, unknown>[];
};

function ogImage(data: WeekEdition, lang: Lang): string | null {
  const head = Route.options.head as unknown as HeadFn;
  const out = head({
    loaderData: { kind: "week", edition: data },
    match: {
      context: { lang },
      search: { lang },
      pathname: "/week/2026-W41",
      status: "success",
    },
  });
  return out.meta?.find((m) => m.property === "og:image")?.content ?? null;
}

function links(data: WeekEdition, lang: Lang): HeadLink[] {
  const head = Route.options.head as unknown as HeadFn;
  return head({
    loaderData: { kind: "week", edition: data },
    match: {
      context: { lang },
      search: { lang },
      pathname: "/week/2026-W41",
      status: "success",
    },
  }).links;
}

const hreflangs = (list: HeadLink[]) =>
  list.filter((link) => link.hrefLang).map((link) => link.hrefLang);

describe("week page hreflang", () => {
  it("pairs both languages when both have stories", () => {
    expect(hreflangs(links(edition("Một dòng."), "en"))).toEqual([
      "vi",
      "en",
      "x-default",
    ]);
  });

  it("advertises no alternate when the other language would 404", () => {
    const head = links(edition(null), "en");
    expect(hreflangs(head)).toEqual([]);
    expect(head.find((link) => link.rel === "canonical")?.href).toBe(
      "https://aidr.today/week/2026-W41?lang=en"
    );
  });
});

describe("week page og:image", () => {
  it("prefers the lead story's stored OG card over the on-demand route", () => {
    const data = edition("Một dòng.");
    data.stories = [
      {
        rank: 1,
        item: {
          ...baseItem,
          image_url: "https://example.com/dead.jpg",
          og_card_urls: { en: "https://og.aidr.today/abc/en.png" },
        },
        text_en: "A line.",
        text_vi: "Một dòng.",
      },
    ];
    expect(ogImage(data, "en")).toBe("https://og.aidr.today/abc/en.png");
    expect(ogImage(data, "vi")).toBe(
      "https://aidr.today/api/og/aaaaaaaa11111111.png?lang=vi"
    );
  });

  it("uses the on-demand card when the lead has no stored card", () => {
    const data = edition("Một dòng.");
    data.stories = [
      {
        rank: 1,
        item: {
          ...baseItem,
          image_url:
            "https://images.unsplash.com/photo-123?auto=format&fit=crop&w=1200",
        },
        text_en: "A line.",
        text_vi: "Một dòng.",
      },
    ];
    expect(ogImage(data, "en")).toBe(
      "https://aidr.today/api/og/aaaaaaaa11111111.png?lang=en"
    );
  });

  it("falls back to the site card when there is no lead story", () => {
    const data = edition("Một dòng.");
    data.stories = [];
    expect(ogImage(data, "en")).toBe(SITE_OG_IMAGE_URL);
  });
});

describe("week page JSON-LD dates", () => {
  function webPage(data: WeekEdition) {
    const head = Route.options.head as unknown as HeadFn;
    return head({
      loaderData: { kind: "week", edition: data },
      match: {
        context: { lang: "en" },
        search: { lang: "en" },
        pathname: "/week/2026-W41",
        status: "success",
      },
    }).jsonLd?.find((n) => n["@type"] === "WebPage");
  }

  it("uses the stored edition's own write times", () => {
    expect(
      webPage({ ...edition("Một dòng."), created_at: 1_791_738_000_000 })
    ).toMatchObject({
      datePublished: "2026-10-11T17:00:00.000Z",
      dateModified: "2026-10-11T17:03:39.000Z",
    });
  });

  it("dates an open week by its newest story, not by the request", () => {
    const page = webPage({
      ...edition("Một dòng."),
      updated_at: Date.now(),
      provisional: true,
    });
    expect(page?.dateModified).toBe(
      new Date(item.published_at * 1000).toISOString()
    );
    expect(page).not.toHaveProperty("datePublished");
  });
});
