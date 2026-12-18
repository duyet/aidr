import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  decodeHtmlEntities,
  enrichMissingContent,
  parseOgTags,
  preferCompleteSummary,
  summaryLooksCutOff,
} from "../enrich.js";
import type { FetchedItem } from "../sources/types.js";

describe("summaryLooksCutOff teaser endings", () => {
  it("flags WordPress [Ellipsis] and read-more teasers", () => {
    for (const text of [
      "Sam Altman unveiled Dots, failing to keep users' data safe. […]",
      "Sam Altman unveiled Dots. [...]",
      "Sam Altman unveiled Dots. Read more",
      "Sam Altman unveiled Dots. Continue reading →",
      "Sam Altman unveiled Dots…",
    ]) {
      expect(summaryLooksCutOff(text)).toBe(true);
    }
  });

  it("does not flag a finished sentence", () => {
    expect(summaryLooksCutOff("Sam Altman unveiled Dots.")).toBe(false);
    expect(
      summaryLooksCutOff("Readers can read more about Dots in the docs.")
    ).toBe(false);
  });

  it("lets the full article body replace a [Ellipsis] teaser", () => {
    expect(
      preferCompleteSummary(
        "Sam Altman unveiled Dots. […]",
        "Sam Altman unveiled Dots, an agent that promises privacy."
      )
    ).toBe("Sam Altman unveiled Dots, an agent that promises privacy.");
  });
});

describe("decodeHtmlEntities", () => {
  it("decodes named entities", () => {
    expect(decodeHtmlEntities("Tom &amp; Jerry")).toBe("Tom & Jerry");
    expect(decodeHtmlEntities("&lt;b&gt;bold&lt;/b&gt;")).toBe("<b>bold</b>");
    expect(decodeHtmlEntities("&ldquo;quoted&rdquo;")).toBe("“quoted”");
  });

  it("decodes decimal and hex numeric entities", () => {
    expect(decodeHtmlEntities("&#65;&#66;&#67;")).toBe("ABC");
    expect(decodeHtmlEntities("&#x41;&#x42;")).toBe("AB");
  });

  it("leaves unknown named entities untouched", () => {
    expect(decodeHtmlEntities("&unknownentity;")).toBe("&unknownentity;");
  });

  it("decodes double-escaped ampersands in query strings", () => {
    expect(decodeHtmlEntities("https://x?a=1&amp;amp;b=2")).toBe(
      "https://x?a=1&b=2"
    );
  });
});

describe("parseOgTags", () => {
  it("drops page chrome before the article text", () => {
    const html = `<html><head><meta property="og:description" content="← Back to live feed · 2 stories across 1 day Consumer card issuers saw fraud fall." /></head></html>`;
    expect(parseOgTags(html).description).toBe(
      "Consumer card issuers saw fraud fall."
    );
  });

  it("replaces a cut-off og:description with the article paragraphs", () => {
    const html = `
      <html><head>
        <meta property="og:description" content="An IPO prospectus seen by Reu…" />
      </head><body>
        <p>An IPO prospectus seen by Reuters put the first-year loss at $41.97 billion.</p>
      </body></html>
    `;
    expect(parseOgTags(html).description).toBe(
      "An IPO prospectus seen by Reuters put the first-year loss at $41.97 billion."
    );
  });

  it("extracts og:image, og:description and og:title", () => {
    const html = `
      <html><head>
        <meta property="og:title" content="A Story" />
        <meta property="og:image" content="https://example.com/hero.png" />
        <meta property="og:description" content="A short description." />
      </head></html>
    `;
    expect(parseOgTags(html)).toEqual({
      imageUrl: "https://example.com/hero.png",
      description: "A short description.",
      title: "A Story",
    });
  });

  it("falls back to the document title when og:title is absent", () => {
    const html = `<html><head><title>  A Story
      from the page </title></head></html>`;
    expect(parseOgTags(html).title).toBe("A Story from the page");
  });

  it("reads article:published_time as epoch seconds, ignoring a bad date", () => {
    expect(
      parseOgTags(
        `<meta property="article:published_time" content="2026-10-01T15:34:02.111Z">`
      ).publishedAt
    ).toBe(Date.parse("2026-10-01T15:34:02Z") / 1000);
    expect(
      parseOgTags(`<meta property="article:published_time" content="soon">`)
        .publishedAt
    ).toBeUndefined();
  });

  it("falls back to <meta name=description> when there's no og:description", () => {
    const html = `<meta name="description" content="Fallback description">`;
    expect(parseOgTags(html)).toEqual({
      imageUrl: undefined,
      description: "Fallback description",
    });
  });

  it("prefers og:description over the fallback description tag", () => {
    const html = `
      <meta name="description" content="Fallback">
      <meta property="og:description" content="Preferred">
    `;
    expect(parseOgTags(html).description).toBe("Preferred");
  });

  it("handles content= before the property/name attribute", () => {
    const html = `<meta content="https://example.com/img.jpg" property="og:image">`;
    expect(parseOgTags(html).imageUrl).toBe("https://example.com/img.jpg");
  });

  it("decodes HTML entities in the description", () => {
    const html = `<meta property="og:description" content="Tom &amp; Jerry&#39;s &ldquo;show&rdquo;">`;
    expect(parseOgTags(html).description).toBe("Tom & Jerry's “show”");
  });

  it("decodes HTML entities in og:image query strings", () => {
    const html = `<meta property="og:image" content="https://pbs.twimg.com/card_img/1/x?format=jpg&amp;name=orig">`;
    expect(parseOgTags(html).imageUrl).toBe(
      "https://pbs.twimg.com/card_img/1/x?format=jpg&name=orig"
    );
  });

  it("uses a video poster for a video-only OG page", () => {
    const result = parseOgTags(`
      <meta property="og:video" content="https://example.com/story.mp4">
      <meta property="og:video:poster" content="https://example.com/poster.jpg">
    `);
    expect(result.imageUrl).toBe("https://example.com/poster.jpg");
    expect(result.mediaManifest?.assets).toEqual([
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://example.com/poster.jpg",
      },
    ]);
  });

  it("rejects a relative og:image URL rather than fabricating an absolute one", () => {
    const html = `<meta property="og:image" content="/images/hero.png">`;
    expect(parseOgTags(html).imageUrl).toBeUndefined();
  });

  it("rejects a non-http(s) og:image URL (e.g. data: URI)", () => {
    const html = `<meta property="og:image" content="data:image/png;base64,abc">`;
    expect(parseOgTags(html).imageUrl).toBeUndefined();
  });

  it("returns an empty object when neither tag is present", () => {
    expect(parseOgTags("<html><head></head></html>")).toEqual({
      imageUrl: undefined,
      description: undefined,
    });
  });
});

function makeItem(overrides: Partial<FetchedItem> = {}): FetchedItem {
  return {
    url: "https://example.com/story",
    title: "A story",
    publishedAt: 1700000000,
    ...overrides,
  };
}

function htmlResponse(html: string, contentType = "text/html; charset=utf-8") {
  return new Response(html, {
    status: 200,
    headers: { "content-type": contentType },
  });
}

describe("enrichMissingContent", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("aggregator stories", () => {
    const storyUrl =
      "https://marketbrief.now/geopolitics/us-china-ai-talks-stall-ahead-of-g20-over-surprise-us-chip-rules-e7eef6d1";
    const tweetUrl = "https://x.com/FT/status/2132119814344712550";
    const card =
      "https://marketbrief.now/og/us-china-ai-talks-stall-ahead-of-g20-over-surprise-us-chip-rules-e7eef6d1.png?v=rv196l";
    const upstream =
      "https://pbs.twimg.com/card_img/2132116301094998016/XTc4ySQ3?format=jpg&name=medium";
    const pages = (tweetHtml: string) =>
      vi.fn(async (input: RequestInfo | URL) =>
        htmlResponse(
          String(input) === tweetUrl
            ? tweetHtml
            : `<meta property="og:image" content="${card}">`
        )
      );
    const story = () =>
      makeItem({
        url: storyUrl,
        summary: "A finished summary.",
        sources: [{ kind: "source", author: "@ft", url: tweetUrl }],
      });

    it("takes the image from the source tweet, not the marketbrief card", async () => {
      vi.stubGlobal(
        "fetch",
        pages(`<meta property="og:image" content="${upstream}">`)
      );
      const item = story();
      await enrichMissingContent([item]);
      expect(item.imageUrl).toContain(
        "pbs.twimg.com/card_img/2132116301094998016/XTc4ySQ3"
      );
    });

    it("keeps no image rather than the marketbrief card", async () => {
      vi.stubGlobal("fetch", pages("<title>x</title>"));
      const item = story();
      await enrichMissingContent([item]);
      expect(item.imageUrl).toBeUndefined();
    });
  });

  it("fills in summary and imageUrl for an item missing both", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        htmlResponse(
          `<meta property="og:image" content="https://example.com/og.png">
           <meta property="og:description" content="Fetched description">`
        )
      )
    );

    const item = makeItem();
    await enrichMissingContent([item]);

    expect(item.imageUrl).toBe("https://example.com/og.png");
    expect(item.summary).toBe("Fetched description");
  });

  it("finds og:image behind a large inline head", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          htmlResponse(
            `<style>${" ".repeat(150_000)}</style><meta property="og:image" content="https://example.com/late.png">`
          )
        )
    );
    const item = makeItem();
    await enrichMissingContent([item]);
    expect(item.imageUrl).toBe("https://example.com/late.png");
  });

  describe("arxiv figures", () => {
    const abs = "https://arxiv.org/abs/2601.01234v2";
    const paperHtml = `<html><body>
      <img src="/static/arxiv-logo.svg">
      <img src="2601.01234v1/fig1.png" alt="Figure 1">
      <img src="2601.01234v1/fig2.png">
    </body></html>`;

    it("uses the first figure of the HTML version when the page has no image", async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "https://arxiv.org/html/2601.01234") {
          return htmlResponse(paperHtml);
        }
        return htmlResponse("<title>abs</title>");
      });
      vi.stubGlobal("fetch", fetchMock);

      const item = makeItem({ url: abs, summary: "A finished summary." });
      await enrichMissingContent([item]);

      expect(item.imageUrl).toBe(
        "https://arxiv.org/html/2601.01234v1/fig1.png"
      );
      expect(item.mediaManifest?.assets[0]?.url).toBe(item.imageUrl);
    });

    it("reads past 400 KB of SVG figures to the first raster one (defect: 2509.24372 kept no picture)", async () => {
      const longPaper = `<html><body>
        <object type="image/svg+xml" data="2601.01234v1/fig1.svg"></object>
        <p>${"x".repeat(450_000)}</p>
        <img src="2601.01234v1/appendix-hist.png">
      </body></html>`;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          String(input) === "https://arxiv.org/html/2601.01234"
            ? htmlResponse(longPaper)
            : htmlResponse("<title>abs</title>")
        )
      );
      const item = makeItem({ url: abs, summary: "A finished summary." });
      await enrichMissingContent([item]);
      expect(item.imageUrl).toBe(
        "https://arxiv.org/html/2601.01234v1/appendix-hist.png"
      );
    });

    it("leaves the item alone when the paper has no HTML version", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          String(input).includes("/html/")
            ? new Response("not found", { status: 404 })
            : htmlResponse("<title>abs</title>")
        )
      );
      const item = makeItem({ url: abs, summary: "A finished summary." });
      await enrichMissingContent([item]);
      expect(item.imageUrl).toBeUndefined();
    });
  });

  it("replaces an ellipsis blurb with the complete description parseOgTags chose", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      htmlResponse(`
        <meta property="og:image" content="https://example.com/og.png">
        <meta property="og:description" content="An IPO prospectus seen by Reu…" />
        <p>An IPO prospectus seen by Reuters put the first-year loss at $41.97 billion.</p>
      `)
    );
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      summary: "An IPO prospectus seen by Reu…",
      imageUrl: "https://example.com/already.png",
    });
    await enrichMissingContent([item]);

    expect(fetchMock).toHaveBeenCalled();
    expect(item.summary).toBe(
      "An IPO prospectus seen by Reuters put the first-year loss at $41.97 billion."
    );
  });

  it("never overwrites a summary the adapter already provided (e.g. huggingnews body)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        htmlResponse(
          `<meta property="og:image" content="https://example.com/og.png">
           <meta property="og:description" content="Should be ignored">`
        )
      )
    );

    const item = makeItem({ summary: "Original adapter summary" });
    await enrichMissingContent([item]);

    expect(item.summary).toBe("Original adapter summary");
    expect(item.imageUrl).toBe("https://example.com/og.png");
  });

  it("skips items that already have both fields — never fetches them", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      summary: "Already have this",
      imageUrl: "https://example.com/already.png",
    });
    await enrichMissingContent([item]);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches the page for a picture when the item has only posterless videos", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        htmlResponse(
          `<meta property="og:image" content="https://example.com/hero.jpg">`
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      summary: "A finished summary.",
      media: [
        { type: "video", url: "http://example.com/uploads/2030/10/demo.mp4" },
      ],
    });
    await enrichMissingContent([item]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(item.imageUrl).toBe("https://example.com/hero.jpg");
    expect(item.mediaManifest?.assets).toContainEqual({
      type: "image",
      url: "https://example.com/hero.jpg",
    });
  });

  it("does not fetch when a video's poster already gives the picture", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      summary: "A finished summary.",
      media: [
        {
          type: "video",
          url: "https://example.com/demo.mp4",
          poster_url: "https://example.com/poster.jpg",
        },
      ],
    });
    await enrichMissingContent([item]);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(item.imageUrl).toBe("https://example.com/poster.jpg");
  });

  it("does not treat invalid raw media as hasMedia and retries enrichment", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      htmlResponse(
        `<meta property="og:description" content="Recovered description">
         <meta property="og:image" content="https://example.com/recovered.png">`
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      media: [{ type: "image", url: "http://127.0.0.1/private.png" }],
    });
    await enrichMissingContent([item]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(item.imageUrl).toBe("https://example.com/recovered.png");
    expect(item.mediaManifest?.assets).toEqual([
      { type: "image", url: "https://example.com/recovered.png" },
    ]);
  });

  it("only reads text/html responses, ignoring e.g. a PDF or JSON URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("%PDF-1.4 ...", {
          status: 200,
          headers: { "content-type": "application/pdf" },
        })
      )
    );

    const item = makeItem();
    await enrichMissingContent([item]);

    expect(item.summary).toBeUndefined();
    expect(item.imageUrl).toBeUndefined();
  });

  it("swallows a fetch failure for one item without affecting others", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(
        htmlResponse(
          `<meta property="og:description" content="Second item works">`
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const failing = makeItem({ url: "https://example.com/a" });
    const working = makeItem({ url: "https://example.com/b" });
    await enrichMissingContent([failing, working]);

    expect(failing.summary).toBeUndefined();
    expect(working.summary).toBe("Second item works");
  });

  it("caps the number of fetches at 20, ignoring the rest", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async () =>
        htmlResponse(`<meta property="og:description" content="d">`)
      );
    vi.stubGlobal("fetch", fetchMock);

    const items = Array.from({ length: 25 }, (_, i) =>
      makeItem({ url: `https://example.com/${i}` })
    );
    await enrichMissingContent(items);

    expect(fetchMock).toHaveBeenCalledTimes(20);
  });

  it("never throws even when every fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const items = [makeItem()];
    await expect(enrichMissingContent(items)).resolves.toBeUndefined();
  });

  it("prefers the og:image of a source-kind entry over the item's own (aggregator) URL", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "https://x.com/someone/status/1")
        return htmlResponse(
          `<meta property="og:image" content="https://pbs.twimg.com/story.jpg">`
        );
      return htmlResponse(
        `<meta property="og:image" content="https://huggingnews.com/og-image.png">
         <meta property="og:description" content="Body from aggregator page">`
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      url: "https://huggingnews.com/ai/some-slug",
      sources: [
        {
          kind: "source",
          url: "https://x.com/someone/status/1",
        },
      ],
    });
    await enrichMissingContent([item]);

    expect(item.imageUrl).toBe("https://pbs.twimg.com/story.jpg");
    expect(item.summary).toBe("Body from aggregator page");
  });

  it("blocks a known aggregator branding og:image and falls back to no image when no source URL helps", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          htmlResponse(
            `<meta property="og:image" content="https://huggingnews.com/og-image.png">`
          )
        )
    );

    const item = makeItem({ url: "https://huggingnews.com/ai/some-slug" });
    await enrichMissingContent([item]);

    expect(item.imageUrl).toBeUndefined();
  });

  it("collects a bounded manifest and keeps a video poster nested", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        htmlResponse(`
          <meta property="og:image" content="https://example.com/poster.jpg">
          <meta name="twitter:image" content="https://example.com/alternate.jpg">
          <script type="application/ld+json">
            {"@type":"VideoObject","contentUrl":"https://example.com/story.mp4",
             "thumbnailUrl":"https://example.com/poster.jpg"}
          </script>
        `)
      )
    );

    const item = makeItem();
    await enrichMissingContent([item]);

    expect(item.mediaManifest?.assets).toEqual([
      { type: "image", url: "https://example.com/alternate.jpg" },
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://example.com/poster.jpg",
      },
    ]);
    expect(item.imageUrl).toBe("https://example.com/alternate.jpg");
  });

  it("falls back to item.url's og:image when the source-kind URL has no usable image", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "https://x.com/someone/status/1")
        return htmlResponse("<html></html>");
      return htmlResponse(
        `<meta property="og:image" content="https://example.com/article-thumb.jpg">`
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const item = makeItem({
      url: "https://example.com/story",
      sources: [{ kind: "source", url: "https://x.com/someone/status/1" }],
    });
    await enrichMissingContent([item]);

    expect(item.imageUrl).toBe("https://example.com/article-thumb.jpg");
  });
});
