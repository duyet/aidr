import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isLanguageNeutralSsrPath } from "./locale-routing";
import { INDEXABLE_ROBOTS, routeIndexability } from "./route-indexability";
import { SITE_URL } from "./site";
import {
  buildSitemapXml,
  escapeXml,
  ROBOTS_BLOCKED_CRAWLERS,
  robotsTxt,
  safeSitemapResponse,
  staticSitemapUrls,
  storySitemapUrl,
  storySitemapUrls,
} from "./sitemap";

describe("escapeXml", () => {
  it("escapes markup-sensitive characters", () => {
    expect(escapeXml(`<a href="x">&'`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&apos;"
    );
  });
});

describe("buildSitemapXml", () => {
  it("emits a valid urlset with loc and optional lastmod", () => {
    const xml = buildSitemapXml([
      { loc: `${SITE_URL}/`, changefreq: "hourly", priority: "1.0" },
      {
        loc: `${SITE_URL}/abcdef12`,
        lastmod: "2026-08-16",
        changefreq: "daily",
        priority: "0.7",
      },
    ]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(
      'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
    );
    expect(xml).toContain(`<loc>${SITE_URL}/</loc>`);
    expect(xml).toContain(`<loc>${SITE_URL}/abcdef12</loc>`);
    expect(xml).toContain("<lastmod>2026-08-16</lastmod>");
    expect(xml).toContain("</urlset>");
  });

  it("escapes loc values so the document stays well-formed", () => {
    const xml = buildSitemapXml([{ loc: `${SITE_URL}/a&b` }]);
    expect(xml).toContain(`<loc>${SITE_URL}/a&amp;b</loc>`);
    expect(xml).not.toContain(`${SITE_URL}/a&b`);
  });
});

describe("staticSitemapUrls", () => {
  it("includes the homepage and top-level marketing routes", () => {
    const locs = staticSitemapUrls().map((u) => u.loc);
    expect(locs).toContain(`${SITE_URL}/?lang=vi`);
    expect(locs).toContain(`${SITE_URL}/?lang=en`);
    expect(locs).not.toContain(`${SITE_URL}/`);
    expect(locs).toContain(`${SITE_URL}/about`);
    expect(locs).toContain(`${SITE_URL}/brand`);
    expect(locs).toContain(`${SITE_URL}/mcp?lang=vi`);
    expect(locs).toContain(`${SITE_URL}/mcp?lang=en`);
    expect(locs).toContain(`${SITE_URL}/subscribe?lang=vi`);
    expect(locs).toContain(`${SITE_URL}/release?lang=en`);
    expect(locs).toContain(`${SITE_URL}/privacy`);
    expect(locs).toContain(`${SITE_URL}/terms`);
    expect(locs).toContain(`${SITE_URL}/contribute?lang=en`);
    expect(locs).not.toContain(`${SITE_URL}/mcp`);
    expect(locs).not.toContain(`${SITE_URL}/extension`);
  });
});

describe("static sitemap URLs are indexable canonicals", () => {
  // Live defects this pins: release notes at /release/vX.Y.Z were listed but
  // served `noindex`; /weeks and /calendar were listed bare although their
  // canonical carries `?lang=`; and nine `.md` twins were listed as pages.
  const urls = staticSitemapUrls().map((entry) => new URL(entry.loc));

  it("lists only URLs the route gate indexes", () => {
    for (const url of urls) {
      expect(
        routeIndexability({ pathname: url.pathname, search: url.searchParams })
          .robots,
        url.href
      ).toBe(INDEXABLE_ROBOTS);
    }
  });

  it("lists a localized page only at its explicit-locale canonicals", () => {
    for (const url of urls) {
      const localized = !isLanguageNeutralSsrPath(url.pathname);
      expect(url.searchParams.has("lang"), url.href).toBe(localized);
    }
    const locs = urls.map((url) => url.href);
    for (const path of ["/weeks", "/calendar", "/release/v0.1.13"]) {
      expect(locs).toContain(`${SITE_URL}${path}?lang=vi`);
      expect(locs).toContain(`${SITE_URL}${path}?lang=en`);
      expect(locs).not.toContain(`${SITE_URL}${path}`);
    }
  });

  it("lists HTML pages, not their Markdown twins", () => {
    expect(urls.filter((url) => url.pathname.endsWith(".md"))).toEqual([]);
  });
});

describe("storySitemapUrl", () => {
  const item = {
    id: "abcdef12deadbeef",
    category: "Research",
    published_at: 1_787_000_000,
  };

  it("emits exactly one explicit URL per story locale", () => {
    expect(storySitemapUrls(item).map((url) => url.loc)).toEqual([
      `${SITE_URL}/abcdef12?lang=vi`,
      `${SITE_URL}/abcdef12?lang=en`,
    ]);
    expect(storySitemapUrl(item).loc).toBe(`${SITE_URL}/abcdef12?lang=vi`);
  });
});

/**
 * Strict readers reject the whole file on an unknown directive (Lighthouse:
 * "robots.txt is not valid — 1 error found, Line 5, Unknown directive"), so
 * this pins the file to the directives the standard actually defines. Commented
 * lines are legal and ignored, which is where the llms.txt pointer lives.
 */
const KNOWN_ROBOTS_DIRECTIVES = new Set([
  "user-agent",
  "allow",
  "disallow",
  "crawl-delay",
  "sitemap",
  "host",
]);

/** Disallow paths per `User-agent` group. */
function robotsGroups(text: string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  let current: string[] = [];
  for (const line of text.split("\n")) {
    const agent = /^User-agent: (.+)$/.exec(line);
    if (agent?.[1]) {
      current = [];
      groups.set(agent[1], current);
    }
    const path = /^Disallow: (.+)$/.exec(line)?.[1];
    if (path) current.push(path);
  }
  return groups;
}

describe("robotsTxt", () => {
  it("points crawlers at the sitemap", () => {
    const text = robotsTxt();
    expect(text).toMatch(/^User-agent: \*$/m);
    expect(text).toContain("Allow: /");
    expect(text).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
  });

  it("keeps crawlers off the auth pages and never off a sitemap page", () => {
    const disallowed = robotsGroups(robotsTxt()).get("*") ?? [];
    expect(disallowed).toEqual(["/sign-in", "/sign-up", "/account"]);
    const blocked = (path: string) =>
      disallowed.some((prefix) => prefix && path.startsWith(prefix));
    expect(blocked("/sign-in?redirect_url=%2Fabcdef12")).toBe(true);
    for (const { loc } of staticSitemapUrls()) {
      expect(blocked(new URL(loc).pathname), loc).toBe(false);
    }
    const story = {
      id: "abcdef12deadbeef",
      category: null,
      published_at: 1_787_000_000,
    };
    for (const { loc } of storySitemapUrls(story)) {
      expect(blocked(new URL(loc).pathname), loc).toBe(false);
    }
  });

  it("keeps each SEO-audit crawler off the whole site and no one else", () => {
    const groups = robotsGroups(robotsTxt());
    // A named group replaces `*` for that crawler, so anything short of
    // `Disallow: /` would reopen the auth pages to it.
    for (const name of ROBOTS_BLOCKED_CRAWLERS) {
      expect(groups.get(name), name).toEqual(["/"]);
    }
    expect([...groups.keys()].sort()).toEqual(
      ["*", ...ROBOTS_BLOCKED_CRAWLERS].sort()
    );
  });

  it("keeps the llms.txt pointer as a comment, never a directive", () => {
    const text = robotsTxt();
    expect(text).toContain(`# LLMs-txt: ${SITE_URL}/llms.txt`);
    expect(text).not.toMatch(/^LLMs-txt:/m);
  });

  it("emits no unknown directive and every line is well-formed", () => {
    const lines = robotsTxt().split("\n");
    const directives: string[] = [];
    for (const [index, line] of lines.entries()) {
      if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
      const [name, ...value] = line.split(":");
      expect(
        value.join(":").trim(),
        `line ${index + 1} needs a value`
      ).not.toBe("");
      const field = name?.trim().toLowerCase() ?? "";
      expect(
        KNOWN_ROBOTS_DIRECTIVES.has(field),
        `line ${index + 1}: unknown directive "${field}"`
      ).toBe(true);
      directives.push(field);
    }
    expect(directives).toContain("sitemap");
  });

  it("matches the committed public/robots.txt origin file", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const published = readFileSync(
      join(here, "../../public/robots.txt"),
      "utf8"
    );
    expect(published).toBe(robotsTxt());
  });
});

describe("safeSitemapResponse", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("stays 200 XML when env/DB throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await safeSitemapResponse(async () => {
      throw new Error("env/DB unavailable");
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/application\/xml/);
    const xml = await res.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(`<loc>${SITE_URL}/?lang=vi</loc>`);
    expect(xml).toContain("</urlset>");
    expect(console.error).toHaveBeenCalled();
  });

  it("stays 200 XML when DB property access throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await safeSitemapResponse(async () => {
      const env = {
        get DB(): D1Database {
          throw new Error("D1 binding getter failed");
        },
      };
      return env.DB
        ? Promise.reject(new Error("unreachable"))
        : staticSitemapUrls();
    });
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain(
      'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
    );
    expect(xml).toContain(`<loc>${SITE_URL}/?lang=vi</loc>`);
  });

  it("returns loaded urls when the loader succeeds", async () => {
    const res = await safeSitemapResponse(() => [{ loc: `${SITE_URL}/about` }]);
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain(`<loc>${SITE_URL}/about</loc>`);
    expect(xml).not.toContain(`<loc>${SITE_URL}/mcp</loc>`);
  });
});
