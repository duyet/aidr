import { describe, expect, it } from "vitest";
import { purgeStoryHtml } from "./global-html-cache";
import {
  type CapturedPage,
  captureProblem,
  carryProblem,
  fetchStaticStory,
  isSettled,
  pagesWithAssets,
  parseSitemapStories,
  parseStaticManifest,
  parseStaticStoryPath,
  pinnedAssets,
  planStaticPages,
  type StaticPageEntry,
  type StaticStory,
  serializeStaticManifest,
  sha256Hex,
  staticOffKey,
  staticStoryFile,
  staticStoryForRequest,
  stripEdgeInsertions,
} from "./static-pages";

const NOW = Date.parse("2026-12-12T08:00:00Z");
const RENDER = "a1b2c3d4e5f6";

const capture = (story: StaticStory, page: Omit<CapturedPage, "render">) =>
  captureProblem(story, { render: RENDER, ...page }, RENDER);

function page(lang: "en" | "vi", id = "abcdef12", extra = ""): string {
  return `<!DOCTYPE html><html lang="${lang}"><head><link rel="canonical" href="https://aidr.today/${id}?lang=${lang}"/>${extra}</head><body></body></html>`;
}

function entry(over: Partial<StaticPageEntry> = {}): StaticPageEntry {
  return {
    id: "abcdef12",
    lang: "en",
    lastmod: "2026-12-01",
    sha256: "a".repeat(64),
    assets: ["assets/index-a.js"],
    ...over,
  };
}

describe("static story URLs", () => {
  it("keeps each language in its own path and file", () => {
    expect(parseStaticStoryPath("/en/abcdef12")).toEqual({
      lang: "en",
      id: "abcdef12",
    });
    expect(parseStaticStoryPath("/vi/abcdef12")).toEqual({
      lang: "vi",
      id: "abcdef12",
    });
    expect(staticStoryFile({ lang: "vi", id: "abcdef12" })).toBe(
      "vi/abcdef12.html"
    );
    for (const path of [
      "/fr/abcdef12",
      "/en/abcdef1",
      "/en/abcdef12/x",
      "/abcdef12",
    ]) {
      expect(parseStaticStoryPath(path)).toBeNull();
    }
  });

  it("answers only a story request with exactly one valid lang", () => {
    const at = (path: string) =>
      staticStoryForRequest(new URL(`https://aidr.today${path}`));
    expect(at("/abcdef12?lang=vi")).toEqual({ id: "abcdef12", lang: "vi" });
    expect(at("/abcdef12?lang=en&utm_source=x")).toEqual({
      id: "abcdef12",
      lang: "en",
    });
    expect(at("/abcdef12")).toBeNull();
    expect(at("/abcdef12?lang=en&lang=vi")).toBeNull();
    expect(at("/abcdef12?lang=fr")).toBeNull();
    expect(at("/date/2026-12-01?lang=en")).toBeNull();
  });
});

describe("fetchStaticStory", () => {
  const assets = (files: Record<string, string>, off: string[] = []) =>
    ({
      OG_CACHE: {
        head: async (key: string) => (off.includes(key) ? {} : null),
      },
      ASSETS: {
        fetch: async (req: Request) => {
          const body = files[new URL(req.url).pathname];
          return body === undefined
            ? new Response("missing", { status: 404 })
            : new Response(body, { status: 200 });
        },
      },
    }) as unknown as Parameters<typeof fetchStaticStory>[1];

  it("serves the file of the requested language", async () => {
    const res = await fetchStaticStory(
      new Request("https://aidr.today/abcdef12?lang=vi"),
      assets({ "/en/abcdef12": "EN", "/vi/abcdef12": "VI" })
    );
    expect(res?.status).toBe(200);
    expect(res?.headers.get("content-language")).toBe("vi");
    expect(await res?.text()).toBe("VI");
  });

  it("never serves the other language when this one has no file", async () => {
    const res = await fetchStaticStory(
      new Request("https://aidr.today/abcdef12?lang=vi"),
      assets({ "/en/abcdef12": "EN" })
    );
    expect(res).toBeNull();
  });

  it("renders instead once an editor changed the story", async () => {
    const res = await fetchStaticStory(
      new Request("https://aidr.today/abcdef12?lang=en"),
      assets({ "/en/abcdef12": "EN" }, [staticOffKey("abcdef12ffff")])
    );
    expect(res).toBeNull();
  });

  it("leaves writes and bare requests to the Worker", async () => {
    const files = assets({ "/en/abcdef12": "EN" });
    expect(
      await fetchStaticStory(
        new Request("https://aidr.today/abcdef12?lang=en", { method: "POST" }),
        files
      )
    ).toBeNull();
    expect(
      await fetchStaticStory(new Request("https://aidr.today/abcdef12"), files)
    ).toBeNull();
  });
});

describe("captureProblem", () => {
  const story = { id: "abcdef12", lang: "en" as const };

  it("accepts a page whose header, document and canonical name the language", () => {
    expect(
      capture(story, {
        status: 200,
        contentLanguage: "en",
        html: page("en"),
      })
    ).toBeNull();
  });

  it("refuses a Vietnamese page for the English file", () => {
    expect(
      capture(story, {
        status: 200,
        contentLanguage: "vi",
        html: page("vi"),
      })
    ).toMatch(/Content-Language/);
    expect(
      capture(story, {
        status: 200,
        contentLanguage: "en",
        html: page("vi"),
      })
    ).toMatch(/html lang/);
  });

  it("refuses a page the live site rendered with other story page code", () => {
    const html = page("en");
    const ok = { status: 200, contentLanguage: "en", html };
    expect(
      captureProblem(story, { ...ok, render: "000000000000" }, RENDER)
    ).toMatch(/rendered by story page code 000000000000, not this build's/);
    expect(captureProblem(story, { ...ok, render: null }, RENDER)).toMatch(
      /\(unknown\)/
    );
  });

  it("refuses redirects, errors and another story's canonical", () => {
    expect(
      capture(story, { status: 307, contentLanguage: "en", html: "" })
    ).toBe("HTTP 307");
    expect(
      capture(story, {
        status: 404,
        contentLanguage: "en",
        html: page("en"),
      })
    ).toBe("HTTP 404");
    expect(
      capture(story, {
        status: 200,
        contentLanguage: "en",
        html: page("en", "12345678"),
      })
    ).toMatch(/canonical/);
  });
});

describe("stripEdgeInsertions", () => {
  const injected =
    '<script type="module" async fetchpriority="low" src="https://aidr.today/.webmcp/bridge.js" data-packs="c2pa,mcp-server-client"></script>';

  it("removes the edge loader so a static serve never carries it twice", () => {
    const html = `<!DOCTYPE html><html lang="en">${injected}<head></head></html>`;
    const once = stripEdgeInsertions(html);
    expect(once).toBe('<!DOCTYPE html><html lang="en"><head></head></html>');
    expect(stripEdgeInsertions(once)).toBe(once);
  });

  it("removes the tag gateway and analytics beacon the edge adds", () => {
    const html =
      '<head><script async src="/hello/"></script></head><body><script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v123" integrity="sha512-x" data-cf-beacon=\'{"token":"t","spa":2}\' crossorigin="anonymous"></script></body>';
    expect(stripEdgeInsertions(html)).toBe("<head></head><body></body>");
  });

  it("keeps the page's own scripts", () => {
    const html = '<script type="module" src="/assets/index-a.js"></script>';
    expect(stripEdgeInsertions(html)).toBe(html);
  });
});

const EDGE_BRIDGE =
  '<script type="module" async fetchpriority="low" src="https://aidr.today/.webmcp/bridge.js" data-packs="c2pa,mcp-server-client"></script>';
const EDGE_GATEWAY =
  "<script>(function(w,i,g){w[g]=w[g]||[];if(typeof w[g].push=='function')w[g].push(i)})\n(window,'G-22PGCY4GEG','google_tags_first_party');</script>" +
  '<script async src="/hello/"></script>\n\t\t\t' +
  "<script>\n\t\t\t\twindow.dataLayer = window.dataLayer || [];\n\t\t\t\tfunction gtag(){dataLayer.push(arguments);}\n\t\t\t\tgtag('js', new Date());\n\t\t\t\tgtag('set', 'developer_id.dYzg1YT', true);\n\t\t\t\tgtag('config', 'G-22PGCY4GEG');\n\t\t\t</script>\n\t\t\t";
const EDGE_BEACON =
  '<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092" integrity="sha512-UKNk8GbxkABxKcXYuLkO16EleLGUkcvJWtpSNmExE0Too3ZaFAxTscNWEc1OdAv5/BikHawapSCaiD2XCmp+Bw==" data-cf-beacon=\'{"version":"2024.11.0","token":"' +
  ["d714390b9b5c4789", "8b74d98c4f1aca0a"].join("") +
  '","r":1,"spa":2}\' crossorigin="anonymous"></script>\n';

function throughEdge(html: string): string {
  return html
    .replace(/(<html\b[^>]*>)/, `$1${EDGE_BRIDGE}`)
    .replace("<head>", `<head>${EDGE_GATEWAY}`)
    .replace("</body>", `${EDGE_BEACON}</body>`);
}

describe("a static page is carried unchanged", () => {
  const app =
    '<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/></head><body><main>hi</main><script>boot()</script></body></html>';

  it("strips every edge insertion, whatever whitespace the zone adds", () => {
    expect(stripEdgeInsertions(throughEdge(app))).toBe(app);
  });

  it("hashes the same when the zone inserts into the stored file again", async () => {
    const file = stripEdgeInsertions(throughEdge(app));
    const carried = stripEdgeInsertions(throughEdge(file));
    expect(await sha256Hex(carried)).toBe(await sha256Hex(file));
  });
});

describe("carryProblem", () => {
  const app = page("en");
  const file = stripEdgeInsertions(throughEdge(app));
  const oldFile = file.replace(
    "<head>",
    `<head>${EDGE_GATEWAY.replace('<script async src="/hello/"></script>', "")}`
  );

  it("carries a file whose bytes equal its manifest hash", async () => {
    const live = entry({ sha256: await sha256Hex(file) });
    expect(await carryProblem(live, { status: 200, html: file })).toBeNull();
  });

  it("refuses bytes that differ from the manifest hash", async () => {
    const live = entry({ sha256: await sha256Hex(file) });
    expect(await carryProblem(live, { status: 200, html: page("vi") })).toBe(
      "sha256 differs"
    );
    expect(await carryProblem(live, { status: 404, html: file })).toBe(
      "HTTP 404"
    );
  });

  it("refuses a file that still holds an edge insertion, though its hash matches", async () => {
    const live = entry({ sha256: await sha256Hex(oldFile) });
    expect(await carryProblem(live, { status: 200, html: oldFile })).toMatch(
      /edge insertion left.*google_tags_first_party/
    );
  });

  it("captures nothing that holds an edge insertion", () => {
    expect(
      capture(
        { id: "abcdef12", lang: "en" },
        { status: 200, contentLanguage: "en", html: oldFile }
      )
    ).toMatch(/edge insertion left/);
  });
});

describe("parseSitemapStories", () => {
  it("reads story URLs and their lastmod, nothing else", () => {
    const xml = `<urlset>
  <url>
    <loc>https://aidr.today/08fa54c0?lang=vi</loc>
    <lastmod>2026-12-01</lastmod>
  </url>
  <url>
    <loc>https://aidr.today/08fa54c0?lang=en</loc>
    <lastmod>2026-12-02</lastmod>
  </url>
  <url>
    <loc>https://aidr.today/about</loc>
    <lastmod>2026-12-02</lastmod>
  </url>
</urlset>`;
    expect(parseSitemapStories(xml)).toEqual([
      { id: "08fa54c0", lang: "vi", lastmod: "2026-12-01" },
      { id: "08fa54c0", lang: "en", lastmod: "2026-12-02" },
    ]);
  });
});

describe("isSettled", () => {
  it("counts the 72 h from the end of the lastmod day", () => {
    expect(isSettled("2026-12-08", NOW)).toBe(true);
    expect(isSettled("2026-12-09", NOW)).toBe(false);
    expect(isSettled("not-a-day", NOW)).toBe(false);
  });
});

describe("planStaticPages", () => {
  const listed = (id: string, lastmod: string, lang: "en" | "vi" = "en") => ({
    id,
    lang,
    lastmod,
  });

  it("keeps unchanged pages, drops changed or removed ones, captures settled new ones", () => {
    const plan = planStaticPages({
      liveRender: RENDER,
      render: RENDER,
      live: [
        entry({ id: "aaaaaaa1" }),
        entry({ id: "aaaaaaa2" }),
        entry({ id: "aaaaaaa3" }),
      ],
      sitemap: [
        listed("aaaaaaa1", "2026-12-01"),
        listed("aaaaaaa2", "2026-12-11"),
        listed("bbbbbbb1", "2026-12-05"),
        listed("bbbbbbb1", "2026-12-05", "vi"),
        listed("ccccccc1", "2026-12-11"),
      ],
      nowMs: NOW,
      maxCaptures: 10,
      maxPages: 100,
    });
    expect(plan.keep.map((p) => p.id)).toEqual(["aaaaaaa1"]);
    expect(plan.dropped).toBe(2);
    expect(plan.capture).toEqual([
      listed("bbbbbbb1", "2026-12-05"),
      listed("bbbbbbb1", "2026-12-05", "vi"),
    ]);
  });

  it("captures newest first within the run and file budgets", () => {
    const sitemap = [
      listed("ddddddd1", "2026-11-01"),
      listed("ddddddd2", "2026-12-03"),
      listed("ddddddd3", "2026-11-20"),
    ];
    const run = planStaticPages({
      liveRender: RENDER,
      render: RENDER,
      live: [],
      sitemap,
      nowMs: NOW,
      maxCaptures: 2,
      maxPages: 100,
    });
    expect(run.capture.map((s) => s.id)).toEqual(["ddddddd2", "ddddddd3"]);
    const full = planStaticPages({
      liveRender: RENDER,
      render: RENDER,
      live: [entry({ id: "ddddddd9", lastmod: "2026-11-01" })],
      sitemap: [...sitemap, listed("ddddddd9", "2026-11-01")],
      nowMs: NOW,
      maxCaptures: 10,
      maxPages: 2,
    });
    expect(full.capture.map((s) => s.id)).toEqual(["ddddddd2"]);
  });
});

describe("pages rendered by older story page code", () => {
  const OLDER = "000000000000";
  const live = Array.from({ length: 100 }, (_, i) =>
    entry({ id: `b${String(i).padStart(7, "0")}` })
  );
  const sitemap = live.map((p) => ({
    id: p.id,
    lang: p.lang,
    lastmod: p.lastmod,
  }));
  const plan = (liveRender: string | null, listed = sitemap) =>
    planStaticPages({
      live,
      liveRender,
      render: RENDER,
      sitemap: listed,
      nowMs: NOW,
      maxCaptures: 40,
      maxPages: 1000,
    });

  it("are not carried, though the sitemap lists them unchanged", () => {
    const stale = plan(OLDER);
    expect(stale.keep).toEqual([]);
    expect(stale.stale).toBe(100);
    expect(plan(RENDER).keep).toHaveLength(100);
    expect(plan(RENDER).stale).toBe(0);
  });

  it("count a manifest that did not record its render version as older", () => {
    expect(plan(null).keep).toEqual([]);
  });

  it("are dropped whole, not held back by the sitemap's 5% drop guard", () => {
    const stale = plan(OLDER);
    expect(stale.held).toBeUndefined();
    expect(stale.dropped).toBe(0);
  });

  it("are captured again, up to the run's budget", () => {
    expect(plan(OLDER).capture).toHaveLength(40);
  });

  it("stay dropped when the sitemap is unreadable", () => {
    const stale = plan(OLDER, null as never);
    expect(stale.keep).toEqual([]);
    expect(stale.capture).toEqual([]);
  });
});

describe("a sitemap that cannot be trusted", () => {
  const live = Array.from({ length: 100 }, (_, i) =>
    entry({ id: `a${String(i).padStart(7, "0")}` })
  );

  it("keeps every live page when the sitemap is unreadable", () => {
    const plan = planStaticPages({
      liveRender: RENDER,
      render: RENDER,
      live,
      sitemap: null,
      nowMs: NOW,
      maxCaptures: 10,
      maxPages: 1000,
    });
    expect(plan.keep).toHaveLength(100);
    expect(plan.capture).toEqual([]);
    expect(plan.held).toMatch(/unreadable/);
  });

  it("keeps every live page when the sitemap would drop too many", () => {
    const plan = planStaticPages({
      liveRender: RENDER,
      render: RENDER,
      live,
      sitemap: [],
      nowMs: NOW,
      maxCaptures: 10,
      maxPages: 1000,
    });
    expect(plan.keep).toHaveLength(100);
    expect(plan.held).toMatch(/drop 100 of 100/);
  });
});

describe("editorial takedown", () => {
  it("purging a story's pages also takes its static file out of service", async () => {
    const written: string[] = [];
    const bucket = {
      delete: async () => {},
      put: async (key: string) => {
        written.push(key);
      },
    } as unknown as R2Bucket;
    await purgeStoryHtml({ OG_CACHE: bucket }, ["abcdef12" + "0".repeat(56)]);
    expect(written).toEqual([staticOffKey("abcdef12")]);
  });
});

describe("pagesWithAssets", () => {
  it("ships only pages whose every chunk the deploy holds", () => {
    const ok = entry({ id: "11111111", assets: ["assets/a.js"] });
    const broken = entry({
      id: "22222222",
      assets: ["assets/a.js", "assets/gone.css"],
    });
    const { ship, missing } = pagesWithAssets(
      [ok, broken],
      (a) => a === "assets/a.js"
    );
    expect(ship).toEqual([ok]);
    expect(missing).toEqual([broken]);
  });
});

describe("static manifest", () => {
  it("round-trips and pins every chunk a page loads once", () => {
    const pages = [
      entry({ assets: ["assets/b.js", "assets/a.css"] }),
      entry({ id: "12345678", assets: ["assets/a.css"] }),
    ];
    expect(
      parseStaticManifest(JSON.parse(serializeStaticManifest(pages, RENDER)))
        .pages
    ).toEqual(pages);
    expect(pinnedAssets(pages)).toEqual(["assets/a.css", "assets/b.js"]);
  });

  it("records the render version, and reads a version 2 manifest as having none", () => {
    const pages = [entry()];
    const written = JSON.parse(serializeStaticManifest(pages, RENDER));
    expect(written.version).toBe(3);
    expect(parseStaticManifest(written).render).toBe(RENDER);
    const { render: _, ...rest } = written;
    const v2 = { ...rest, version: 2 };
    expect(parseStaticManifest(v2)).toEqual({ render: null, pages });
    expect(() => parseStaticManifest(rest)).toThrow(/render/);
  });

  it("stays under the Workers 25 MiB asset limit at production scale", () => {
    // 2026-12-14: 11,593 pages, 68 assets each, 51 distinct lists; inline,
    // the manifest was 25.4 MiB and the deploy failed.
    const lists = Array.from({ length: 51 }, (_, s) =>
      Array.from({ length: 68 }, (_, a) => `assets/chunk-${s}-${a}-Abc123xy.js`)
    );
    const pages = Array.from({ length: 40_000 }, (_, i) =>
      entry({
        id: i.toString(16).padStart(8, "0"),
        assets: lists[i % lists.length],
      })
    );
    const json = serializeStaticManifest(pages, RENDER);
    expect(new TextEncoder().encode(json).length).toBeLessThan(
      25 * 1024 * 1024
    );
    const parsed = parseStaticManifest(JSON.parse(json)).pages;
    expect(parsed).toHaveLength(pages.length);
    expect([parsed[0], parsed.at(-1)]).toEqual([pages[0], pages.at(-1)]);
  });

  it("rejects a page that names an asset list the manifest lacks", () => {
    expect(() =>
      parseStaticManifest({
        version: 2,
        assetSets: [["assets/a.css"]],
        pages: [{ ...entry(), assets: undefined, assetSet: 3 }],
      })
    ).toThrow(/malformed/);
  });

  it("rejects paths that would write outside the page or asset folders", () => {
    for (const bad of [
      entry({ id: "../../x" }),
      entry({ lang: "fr" as "en" }),
      entry({ assets: ["../wrangler.json"] }),
      entry({ sha256: "nothex" }),
    ]) {
      expect(() =>
        parseStaticManifest(JSON.parse(serializeStaticManifest([bad], RENDER)))
      ).toThrow(/malformed/);
    }
    expect(() => parseStaticManifest({ pages: [] })).toThrow();
  });
});
