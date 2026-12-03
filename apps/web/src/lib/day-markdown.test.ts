/**
 * `/date/YYYY-MM-DD.md`: the agent-readable twin of a day page. It must say
 * the same thing as the HTML page in the requested language, link every story
 * to its explicit-locale permalink, and follow the page's cache rule.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DayArchive } from "./feed-queries";
import type { FeedItem } from "./types";

const getDayArchive =
  vi.fn<(db: unknown, date: string) => Promise<DayArchive>>();
vi.mock("./feed-queries", () => ({
  getDayArchive: (db: unknown, date: string) => getDayArchive(db, date),
}));

const {
  DAY_MARKDOWN_MAX_STORIES,
  handleDayMarkdownRequest,
  inlineText,
  isDayMarkdownPath,
  renderDayMarkdown,
} = await import("./day-markdown");

// 2026-10-03 10:00 in Asia/Ho_Chi_Minh.
const NOW = Date.parse("2026-10-03T03:00:00Z");
const DB = {} as D1Database;

function item(id: string, overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id,
    url: `https://example.com/${id}`,
    title: `Story ${id}`,
    title_vi: `Tin ${id}`,
    summary: null,
    summary_vi: null,
    category: "Models",
    published_at: 1_790_000_000,
    points: 0,
    comments: 0,
    rank_score: 1,
    source_id: "hn",
    tags: [],
    sources: [],
    llm_tokens: 0,
    source_lang: "en",
    image_url: null,
    ...overrides,
  };
}

function archive(overrides: Partial<DayArchive> = {}): DayArchive {
  return {
    date: "2026-08-01",
    day: {
      date: "2026-08-01",
      items: [item("aaaaaaaa11"), item("bbbbbbbb22")],
      categoryCounts: {},
    },
    tldr: {
      date: "2026-08-01",
      bullets_en: [
        { text: "First EN bullet", item_ids: ["aaaaaaaa11"] },
        { text: "Second EN bullet" },
      ],
      bullets_vi: [
        { text: "Ý thứ nhất", item_ids: ["bbbbbbbb22"] },
        { text: "Ý thứ hai" },
      ],
    },
    videos: {
      en: { youtube_id: "dQw4w9WgXcQ", short_id: "abcdefghijk", title: null },
      vi: null,
    },
    prevDate: "2026-07-31",
    nextDate: null,
    ...overrides,
  };
}

const request = (path: string, init?: RequestInit) =>
  new Request(`https://aidr.today${path}`, init);

describe("isDayMarkdownPath", () => {
  it("matches only the day Markdown twin", () => {
    expect(isDayMarkdownPath("/date/2026-08-01.md")).toBe(true);
    expect(isDayMarkdownPath("/date/2026-08-01")).toBe(false);
    expect(isDayMarkdownPath("/date/2026-08-01.md/x")).toBe(false);
    expect(isDayMarkdownPath("/about.md")).toBe(false);
  });
});

describe("renderDayMarkdown", () => {
  it("renders the English page: video links, digest, ranked story links", () => {
    const md = renderDayMarkdown(archive(), "en");
    expect(md).toMatch(/^# AI news for /);
    expect(md).toContain("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(md).toContain("https://www.youtube.com/shorts/abcdefghijk");
    expect(md).toContain(
      "- First EN bullet ([story](https://aidr.today/aaaaaaaa?lang=en))"
    );
    expect(md).toContain(
      "1. [Story aaaaaaaa11](https://aidr.today/aaaaaaaa?lang=en)"
    );
    expect(md).toContain("https://aidr.today/date/2026-08-01?lang=en");
    expect(md).toContain("https://aidr.today/date/2026-07-31.md?lang=en");
    expect(md).not.toContain("Ý thứ nhất");
  });

  it("renders Vietnamese from the vi columns with lang=vi links", () => {
    const md = renderDayMarkdown(archive(), "vi");
    expect(md).toMatch(/^# Tin AI ngày /);
    expect(md).toContain("Ý thứ nhất");
    expect(md).not.toContain("First EN bullet");
    expect(md).toContain(
      "[Tin aaaaaaaa11](https://aidr.today/aaaaaaaa?lang=vi)"
    );
  });

  it("flattens and escapes publisher text so it cannot inject Markdown", () => {
    const md = renderDayMarkdown(
      archive({
        day: {
          date: "2026-08-01",
          items: [
            item("cccccccc33", { title: "Evil](https://x.y)\n# Heading" }),
          ],
          categoryCounts: {},
        },
        tldr: null,
        videos: { en: null, vi: null },
      }),
      "en"
    );
    expect(md).toContain(
      "[Evil\\](https://x.y) \\# Heading](https://aidr.today/cccccccc?lang=en)"
    );
    expect(md).not.toContain("\n# Heading");
  });

  it("bounds the story list", () => {
    const items = Array.from({ length: DAY_MARKDOWN_MAX_STORIES + 5 }, (_, i) =>
      item(`${String(i).padStart(8, "0")}ff`)
    );
    const md = renderDayMarkdown(
      archive({ day: { date: "2026-08-01", items, categoryCounts: {} } }),
      "en"
    );
    expect(md).toContain(`${DAY_MARKDOWN_MAX_STORIES}. [`);
    expect(md).not.toContain(`${DAY_MARKDOWN_MAX_STORIES + 1}. [`);
    expect(md).toContain("5 more stories on the HTML page.");
  });
});

describe("inlineText list markers", () => {
  it.each([
    ["- a", "\\- a"],
    ["+ a", "\\+ a"],
    ["1. a", "1\\. a"],
    ["12) a", "12\\) a"],
  ])("escapes a leading marker in %j", (input, expected) => {
    expect(inlineText(input)).toBe(expected);
  });

  it("leaves markers that are not at the start alone", () => {
    expect(inlineText("a - b + 1. c")).toBe("a - b + 1. c");
    expect(inlineText("2026-10 recap")).toBe("2026-10 recap");
  });
});

describe("renderDayMarkdown story detail", () => {
  const ranked = Array.from({ length: 12 }, (_, i) =>
    item(`${String(i).padStart(2, "0")}aaaaaa`, {
      url: `https://www.publisher${i}.com/post`,
      summary: `EN summary ${i}`,
      summary_vi: i === 0 ? null : `VI tóm tắt ${i}`,
    })
  );
  const day = archive({
    day: { date: "2026-08-01", items: ranked, categoryCounts: {} },
  });

  // An agent answering "what happened that day" from one fetch needs the
  // gist and the publisher, not only a title.
  it("gives each story its publisher host and the top ten their summary", () => {
    const md = renderDayMarkdown(day, "en");
    expect(md).toContain(
      "1. [Story 00aaaaaa](https://aidr.today/00aaaaaa?lang=en) — Models · publisher0.com\n   EN summary 0\n"
    );
    expect(md).toContain("   EN summary 9\n");
    expect(md).not.toContain("EN summary 10");
    expect(md).toContain("— Models · publisher11.com");
  });

  it("never prints the English summary in the Vietnamese edition", () => {
    const md = renderDayMarkdown(day, "vi");
    expect(md).not.toContain("EN summary");
    expect(md).toContain("   VI tóm tắt 1\n");
    expect(md).toMatch(/publisher0\.com\n2\. /);
  });
});

describe("renderDayMarkdown size", () => {
  // get_day_edition refuses a day over the 50,000-byte public read bound, so
  // a busy real day (100 stories, long titles, full summaries and digest)
  // must render under it in either language.
  it("keeps a busy day under the public read bound", () => {
    const long = (seed: string, n: number) =>
      `${seed} Mô hình AI mới ra mắt với hiệu năng vượt trội `
        .repeat(10)
        .slice(0, n);
    const items = Array.from({ length: DAY_MARKDOWN_MAX_STORIES }, (_, i) =>
      item(i.toString(16).padStart(8, "0"), {
        url: `https://www.some-long-publisher-domain-${i}.example.com/a/b`,
        title: long("Title", 200),
        title_vi: long("Tiêu đề", 200),
        summary: long("Summary", 400),
        summary_vi: long("Tóm tắt", 400),
        category: "Open Source",
      })
    );
    const bullets = Array.from({ length: 20 }, (_, i) => ({
      text: long(`Bullet ${i}`, 400),
      item_ids: [items[i].id],
    }));
    const busy = archive({
      day: { date: "2026-08-01", items, categoryCounts: {} },
      tldr: { date: "2026-08-01", bullets_en: bullets, bullets_vi: bullets },
    });
    for (const lang of ["en", "vi"] as const) {
      const markdown = renderDayMarkdown(busy, lang);
      const bytes = new TextEncoder().encode(
        JSON.stringify({ date: "2026-08-01", lang, markdown })
      ).length;
      expect(bytes, lang).toBeLessThan(50_000);
      // Stories past the ceiling are counted, never dropped silently.
      expect(markdown).toMatch(
        /\d+ (more stories on the HTML page|tin khác trên trang HTML)\./
      );
    }
  });
});

describe("handleDayMarkdownRequest", () => {
  beforeEach(() => {
    getDayArchive.mockReset();
    getDayArchive.mockResolvedValue(archive());
  });

  it("serves explicit-locale Markdown with the page's public cache rule", async () => {
    const res = await handleDayMarkdownRequest(
      request("/date/2026-08-01.md?lang=en"),
      DB,
      NOW
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8"
    );
    expect(res.headers.get("content-language")).toBe("en");
    // Settled day: same Cache-Control as the HTML page.
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");
    expect(res.headers.get("vary")).toBeNull();
    expect(getDayArchive).toHaveBeenCalledWith(DB, "2026-08-01");
    expect(await res.text()).toContain("# AI news for");
  });

  it("tags the Markdown and answers a matching If-None-Match with 304", async () => {
    const url = "/date/2026-08-01.md?lang=en";
    const first = await handleDayMarkdownRequest(request(url), DB, NOW);
    const etag = first.headers.get("etag");
    expect(etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
    const again = await handleDayMarkdownRequest(
      request(url, { headers: { "if-none-match": etag as string } }),
      DB,
      NOW
    );
    expect(again.status).toBe(304);
    expect(again.headers.get("cache-control")).toBe(
      first.headers.get("cache-control")
    );
    expect(await again.text()).toBe("");
  });

  it("keeps a header-selected language private", async () => {
    const res = await handleDayMarkdownRequest(
      request("/date/2026-08-01.md", {
        headers: { "accept-language": "en-US" },
      }),
      DB,
      NOW
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary")).toBe("Cookie, Accept-Language");
  });

  it("404s invalid, future, and empty days without leaking a cacheable response", async () => {
    for (const path of ["/date/2026-02-30.md", "/date/2026-10-04.md"]) {
      const res = await handleDayMarkdownRequest(request(path), DB, NOW);
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
    getDayArchive.mockResolvedValue(archive({ day: null, tldr: null }));
    const empty = await handleDayMarkdownRequest(
      request("/date/2026-08-01.md?lang=en"),
      DB,
      NOW
    );
    expect(empty.status).toBe(404);
  });

  // A D1 blip on a real day must not tell crawlers the URL is gone (#904).
  it("500s, uncached and without D1 text, when the read fails", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    getDayArchive.mockRejectedValue(
      new Error("D1_ERROR: Network connection lost.")
    );
    const res = await handleDayMarkdownRequest(
      request("/date/2026-08-01.md?lang=en"),
      DB,
      NOW
    );
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.text()).not.toContain("D1_ERROR");
    quiet.mockRestore();
  });

  it("rejects bad locales and non-GET methods, and 503s without D1", async () => {
    expect(
      (
        await handleDayMarkdownRequest(
          request("/date/2026-08-01.md?lang=fr"),
          DB,
          NOW
        )
      ).status
    ).toBe(400);
    expect(
      (
        await handleDayMarkdownRequest(
          request("/date/2026-08-01.md", { method: "POST" }),
          DB,
          NOW
        )
      ).status
    ).toBe(405);
    expect(
      (
        await handleDayMarkdownRequest(
          request("/date/2026-08-01.md?lang=en"),
          undefined,
          NOW
        )
      ).status
    ).toBe(503);
  });

  it("redirects one legacy locale to lang", async () => {
    const res = await handleDayMarkdownRequest(
      request("/date/2026-08-01.md?locale=en"),
      DB,
      NOW
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://aidr.today/date/2026-08-01.md?lang=en"
    );
  });
});
