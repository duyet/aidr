import { describe, expect, it } from "vitest";
import { ABOUT_FAQ } from "./about-faq";
import { MARKDOWN_MAX_BYTES, utf8Bytes } from "./html-to-markdown";
import {
  PAGE_MARKDOWN_PATHS,
  pageMarkdown,
  pageMarkdownResponse,
  rankedEditionLine,
  renderedPageMarkdownResponse,
  renderedTwinHtmlPath,
} from "./page-markdown";
import { SITE_URL } from "./site";

describe("page markdown", () => {
  it("describes the ranked edition and links the HTML page", () => {
    const body = pageMarkdown("/about.md");
    expect(body).toContain(rankedEditionLine());
    expect(body).toContain(`${SITE_URL}/about`);
    expect(pageMarkdown("/nope.md")).toBeNull();
  });

  it("carries the about questions in about.md only", () => {
    for (const { entries } of ABOUT_FAQ) {
      for (const { question, answer } of entries) {
        expect(pageMarkdown("/about.md")).toContain(
          `### ${question}\n\n${answer}\n`
        );
      }
    }
  });

  it("keeps about.md hand-made and renders every other twin from HTML", () => {
    expect(renderedTwinHtmlPath("/about.md")).toBeNull();
    expect(pageMarkdown("/mcp.md")).toBeNull();
    expect(pageMarkdownResponse("/mcp.md")).toBeNull();
    expect(renderedTwinHtmlPath("/mcp.md")).toBe("/mcp");
    expect(renderedTwinHtmlPath("/release/v0.1.23.md")).toBe(
      "/release/v0.1.23"
    );
    expect(renderedTwinHtmlPath("/release/latest.md")).toBeNull();
    expect(PAGE_MARKDOWN_PATHS).toContain("/models.md");
    expect(PAGE_MARKDOWN_PATHS.some((p) => p.startsWith("/release/"))).toBe(
      false
    );
  });

  it("points about.md at its HTML page as the canonical", () => {
    expect(pageMarkdownResponse("/about.md")?.headers.get("link")).toBe(
      `<${SITE_URL}/about>; rel="canonical"`
    );
  });
});

const PAGE_HTML = `<html><head><title>MCP | AI;DR</title></head><body><nav>Nav</nav><main><h1><span lang="en">MCP Server</span></h1><p>Read news. <a href="/api/mcp">Endpoint</a></p></main></body></html>`;

function twinRequest(path: string, init: RequestInit = {}): Request {
  return new Request(`https://aidr.today${path}`, init);
}

describe("renderedPageMarkdownResponse", () => {
  it("renders the page, adds the key facts and the footer, and sets the canonical", async () => {
    const urls: string[] = [];
    const response = await renderedPageMarkdownResponse(
      twinRequest("/mcp.md?lang=vi"),
      async (url) => {
        urls.push(url);
        return new Response(PAGE_HTML, { status: 200 });
      }
    );
    expect(urls).toEqual([`${SITE_URL}/mcp?lang=vi`]);
    expect(response?.headers.get("content-type")).toBe(
      "text/markdown; charset=utf-8"
    );
    expect(response?.headers.get("link")).toBe(
      `<${SITE_URL}/mcp?lang=vi>; rel="canonical"`
    );
    const body = await response?.text();
    expect(body?.startsWith("# MCP Server\n\n- **Là gì:**")).toBe(true);
    expect(body).toContain("Read news. [Endpoint](https://aidr.today/api/mcp)");
    expect(body).not.toContain("Nav");
    expect(body?.match(/^# /gm)).toHaveLength(1);
    expect(
      body?.endsWith(
        `- [HTML](${SITE_URL}/mcp?lang=vi)\n- [llms.txt](${SITE_URL}/llms.txt)\n`
      )
    ).toBe(true);
  });

  it("asks language-neutral pages for no lang and the changelog for English", async () => {
    const urls: string[] = [];
    const render = async (url: string) => {
      urls.push(url);
      return new Response(PAGE_HTML, { status: 200 });
    };
    await renderedPageMarkdownResponse(
      twinRequest("/terms.md?lang=vi"),
      render
    );
    await renderedPageMarkdownResponse(
      twinRequest("/changelog.md?lang=vi"),
      render
    );
    expect(urls).toEqual([
      `${SITE_URL}/terms`,
      `${SITE_URL}/changelog?lang=en`,
    ]);
  });

  it("returns null for a missing page, a bad lang and a path with no twin", async () => {
    const notFound = async () => new Response("no", { status: 404 });
    expect(
      await renderedPageMarkdownResponse(twinRequest("/mcp.md"), notFound)
    ).toBeNull();
    expect(
      await renderedPageMarkdownResponse(
        twinRequest("/mcp.md?lang=fr"),
        notFound
      )
    ).toBeNull();
    expect(
      await renderedPageMarkdownResponse(twinRequest("/nope.md"), notFound)
    ).toBeNull();
  });

  it("answers a page that fails to render with a Markdown 503 to retry", async () => {
    const response = await renderedPageMarkdownResponse(
      twinRequest("/models.md?lang=en"),
      async () => new Response("boom", { status: 500 })
    );
    expect(response?.status).toBe(503);
    expect(response?.headers.get("retry-after")).toBe("60");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(await response?.text()).toContain(
      `[HTML page](${SITE_URL}/models?lang=en)`
    );
  });

  it("keeps a huge page under 50 KB and links the HTML page", async () => {
    const big = `<main><h1>Big</h1>${"<h2>Entry</h2><p>Some text that repeats here.</p>".repeat(5000)}</main>`;
    const response = await renderedPageMarkdownResponse(
      twinRequest("/changelog.md"),
      async () => new Response(big, { status: 200 })
    );
    const body = (await response?.text()) ?? "";
    expect(utf8Bytes(body)).toBeLessThanOrEqual(MARKDOWN_MAX_BYTES);
    expect(body).toContain("Markdown stops here");
    expect(body).toContain(`[HTML page](${SITE_URL}/changelog?lang=en)`);
    expect(body.endsWith("- [llms.txt](https://aidr.today/llms.txt)\n")).toBe(
      true
    );
  });
});
