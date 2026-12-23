/**
 * The dossier's parsers on responses cut from the live sources (2026-12-14),
 * `readSource` with Firecrawl first and the plain fetch as backup, and the
 * 8-subrequest cap counted at `fetch`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gatherDossier } from "./dossier.js";
import {
  arxivFullText,
  fullTextFacts,
  githubRepoFromUrl,
  isAuthorName,
  markdownFullText,
  nextDossierDue,
  parseFxThread,
  parseHfPaper,
  parseModelCard,
  parsePwcPaper,
  parseReadme,
  pwcSourceRepo,
  usableFullText,
  xStatusIds,
} from "./dossier-parse.js";
import {
  FIRECRAWL_SCRAPE_URL,
  FirecrawlGate,
  jsonParser,
  PAPER_SUBREQUESTS_MAX,
  readSource,
  SubrequestBudget,
} from "./read-source.js";

const fixture = (name: string) =>
  readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
const json = (name: string) => JSON.parse(fixture(name)) as unknown;

afterEach(() => vi.unstubAllGlobals());

describe("parsers on real responses", () => {
  it("reads a Hugging Face paper: facts, repo and models most liked first", () => {
    const hf = parseHfPaper(json("hf-paper-2612.05429.json"));
    expect(hf).toMatchObject({
      kind: "hf",
      upvotes: 208,
      githubRepo: "shengshu-ai/Vidu-S3",
      githubStars: 1602,
      modelRepos: ["GensPI/Vidu-S3", "ml-resources/Vidu-S3", "ryg81/Vidu-S3"],
    });
    expect(hf?.keywords.length).toBe(15);
    expect(hf?.aiSummary).toMatch(/Vidu S3/);
    expect(hf?.authors).toEqual(["Jintao Zhang", "Kai Jiang", "Jintao Chen"]);
  });

  it("keeps a paper with no linked model, no ai_summary gap hidden", () => {
    const hf = parseHfPaper(json("hf-paper-2612.11222.json"));
    expect(hf?.modelRepos).toEqual([]);
    expect(hf?.projectPage).toBe("https://seoul-drive-model.github.io/");
    expect(hf?.mediaUrls.length).toBe(1);
  });

  it("returns null for a body with no title or abstract, so the caller sees an empty read", () => {
    expect(parseHfPaper({ error: "Not found" })).toBeNull();
    expect(parseHfPaper(null)).toBeNull();
  });

  it("reads a paperswithcode.co paper: tldr, techniques with their origin, model repos", () => {
    const pwc = parsePwcPaper(json("pwc-paper-2612.05429.json"));
    expect(pwc).toMatchObject({
      kind: "pwc",
      pwcId: "134617",
      modelRepos: ["GensPI/Vidu-S3"],
      trendingRank: null,
    });
    expect(pwc?.tldr).toMatch(/real-time video generation/);
    expect(pwc?.methods[0]).toEqual({
      slug: "attention-sink",
      name: "Attention Sink",
      kind: "method",
      trendScore: null,
      originPaper: "2309.17453",
    });
    expect(pwc?.tasks[0]).toMatchObject({ kind: "task", originPaper: null });
    expect(pwc?.orgs).toEqual(["GensPI", "Tsinghua University"]);
  });

  it("finds the repo of a paper that has no arXiv id from its source link", () => {
    const body = json("pwc-paper-ubm.json");
    expect(parsePwcPaper(body)?.pwcId).toBe("134857");
    expect(pwcSourceRepo(body)).toBe("facebookresearch/universal-brain");
  });

  it("reads an author's thread: own posts only, best mp4, the HLS url, a name match for isAuthor", () => {
    const body = json("fx-thread-ubm.json") as {
      thread: Record<string, unknown>[];
    };
    body.thread.push({
      id: "1",
      text: "great!",
      author: { screen_name: "someoneelse", name: "Someone" },
    });
    const x = parseFxThread(body, ["Jean-Rémi King", "Other Person"]);
    expect(x).toMatchObject({
      kind: "x",
      postId: "2130621090518974743",
      handle: "@JeanRemiKing",
      isAuthor: true,
      likes: 11480,
    });
    expect(x?.thread.length).toBe(3);
    expect(x?.thread).not.toContain("great!");
    expect(x?.video).toMatchObject({ durationSec: 85, width: 1080 });
    expect(x?.video?.mp4Url).toMatch(
      /^https:\/\/video\.twimg\.com\/.*1080x1080/
    );
    expect(x?.video?.hlsUrl).toMatch(/\.m3u8/);
    expect(parseFxThread(body, ["Nobody"])?.isAuthor).toBe(false);
  });

  it("matches an account name to an author despite accents and case", () => {
    expect(isAuthorName("jean-remi king", ["Jean-Rémi King"])).toBe(true);
    expect(isAuthorName("", ["A"])).toBe(false);
  });

  it("cuts badges and html from a README and the front matter from a model card", () => {
    const readme = parseReadme(
      fixture("readme-2612.11222.txt"),
      "naver-ai/seoul-drive-model",
      58
    );
    expect(readme?.readme).toMatch(/Seoul Drive Model/);
    expect(readme?.readme).not.toMatch(/img\.shields\.io|<div|<sup>|&nbsp;/);
    const card = parseModelCard(
      fixture("model-card-vidu-s3.txt"),
      "GensPI/Vidu-S3"
    );
    expect(card?.text.startsWith("# Vidu S3")).toBe(true);
    expect(card?.text).not.toMatch(/^---|library_name/);
    expect(parseReadme("hi", "a/b", 0)).toBeNull();
  });

  it("names the GitHub repo of a repo, blob or tree url and the X posts in a text", () => {
    expect(
      githubRepoFromUrl("https://github.com/a-b/c.d/blob/main/x.pdf")
    ).toBe("a-b/c.d");
    expect(githubRepoFromUrl("https://example.com/a/b")).toBeNull();
    expect(
      xStatusIds(
        "see https://x.com/jk/status/2130621090518974743 and https://twitter.com/a/status/1234567890 again https://x.com/jk/status/2130621090518974743"
      )
    ).toEqual(["2130621090518974743", "1234567890"]);
  });
});

describe("full text", () => {
  const html = fixture("arxiv-html-2612.11222.txt");

  it("keeps the sections of arXiv HTML, so the deck step can read them again", () => {
    const text = arxivFullText(html);
    expect(text.sections.length).toBeGreaterThanOrEqual(3);
    expect(text.captions.length).toBe(2);
    expect(usableFullText(text)).toBe(true);
  });

  it("stores a hash, the size and the headings, never the text", async () => {
    const text = arxivFullText(html);
    const facts = await fullTextFacts(text);
    expect(facts.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(facts.headings).toEqual(text.sections.map((s) => s.heading));
    expect(facts.chars).toBe(
      text.sections.reduce((n, s) => n + s.text.length, 0)
    );
    expect(JSON.stringify(facts)).not.toContain(
      text.sections[0].text.slice(0, 60)
    );
    expect((await fullTextFacts(arxivFullText(html))).sha256).toBe(
      facts.sha256
    );
    const changed = {
      ...text,
      sections: [
        { ...text.sections[0], text: text.sections[0].text + "!" },
        ...text.sections.slice(1),
      ],
    };
    expect((await fullTextFacts(changed)).sha256).not.toBe(facts.sha256);
  });

  it("splits Firecrawl's markdown of a PDF on its headings", () => {
    const md = [
      "# Title",
      "intro",
      "## 1 Introduction",
      "We study " + "x".repeat(900),
      "## 2 Method",
      "Figure 1: the model.",
      "y".repeat(900),
      "## 3 Results",
      "z".repeat(900),
    ].join("\n");
    const text = markdownFullText(md);
    expect(text.sections.map((s) => s.heading)).toEqual([
      "Title",
      "Introduction",
      "Method",
      "Results",
    ]);
    expect(text.captions).toEqual(["Figure 1: the model."]);
    expect(usableFullText(text)).toBe(true);
    expect(usableFullText(markdownFullText("just a line"))).toBe(false);
  });
});

describe("sweep schedule", () => {
  const first = 1_000_000;
  it("sweeps 6, 24 and 72 hours after first sight, then freezes", () => {
    expect(nextDossierDue(first, first)).toBe(first + 6 * 3600);
    expect(nextDossierDue(first, first + 7 * 3600)).toBe(first + 24 * 3600);
    expect(nextDossierDue(first, first + 30 * 3600)).toBe(first + 72 * 3600);
    expect(nextDossierDue(first, first + 73 * 3600)).toBeNull();
  });
});

// ---- readSource and the subrequest cap ------------------------------------

type Handler = (
  url: string,
  init?: RequestInit
) => Response | Promise<Response>;

function stubFetch(handler: Handler) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      return handler(url, init);
    })
  );
  return calls;
}

const text = (body: string, status = 200) => new Response(body, { status });
const gate = (key: string | undefined = "fc-key", runMax = 2) =>
  new FirecrawlGate(key, runMax, 20);
const ctxFor = (g = gate(), max = PAPER_SUBREQUESTS_MAX) => ({
  budget: new SubrequestBudget(max),
  firecrawl: g,
});
const okMarkdown = (md: string, statusCode = 200) =>
  Response.json({
    success: true,
    data: { markdown: md, metadata: { statusCode } },
  });

describe("readSource", () => {
  const parse = (t: string) => (t.length > 10 ? t : null);

  it("returns the fetch result and spends one subrequest", async () => {
    const calls = stubFetch(() => text("a long enough body"));
    const ctx = ctxFor();
    const r = await readSource("https://example.org/a", ctx, { parse });
    expect(r).toMatchObject({ ok: true, via: "fetch", status: 200 });
    expect(calls).toHaveLength(1);
    expect(ctx.budget.used).toBe(1);
  });

  it("scrapes the fallback page with Firecrawl first and does not fetch when the markdown parses", async () => {
    const calls = stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL
        ? okMarkdown("# the page, as markdown")
        : text("a long enough body")
    );
    const ctx = ctxFor();
    const r = await readSource("https://example.org/a", ctx, {
      parse,
      fallback: { url: "https://example.org/page" },
    });
    expect(r).toMatchObject({
      ok: true,
      via: "firecrawl",
      value: "# the page, as markdown",
    });
    expect(calls.map((c) => c.url)).toEqual([FIRECRAWL_SCRAPE_URL]);
    const scrape = calls[0].init;
    expect(scrape?.method).toBe("POST");
    expect((scrape?.headers as Record<string, string>)?.authorization).toBe(
      "Bearer fc-key"
    );
    expect(JSON.parse(String(scrape?.body))).toMatchObject({
      url: "https://example.org/page",
      formats: [{ type: "markdown" }],
    });
    expect(ctx.budget.used).toBe(1);
    expect(ctx.firecrawl.used).toBe(1);
  });

  it("uses the plain fetch when Firecrawl fails or its markdown does not parse, and scrapes only once", async () => {
    let calls = stubFetch((url) => {
      if (url === FIRECRAWL_SCRAPE_URL) throw new Error("down");
      return text("a long enough body");
    });
    const fetched = await readSource("https://example.org/a", ctxFor(), {
      parse,
      fallback: { url: "https://example.org/p" },
    });
    expect(fetched).toMatchObject({
      ok: true,
      via: "fetch",
      status: 200,
      value: "a long enough body",
    });
    expect(calls.map((c) => c.url)).toEqual([
      FIRECRAWL_SCRAPE_URL,
      "https://example.org/a",
    ]);

    calls = stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL
        ? okMarkdown("short")
        : text("a long enough body")
    );
    const unparsed = await readSource("https://example.org/a", ctxFor(), {
      parse,
      fallback: { url: "https://example.org/p" },
    });
    expect(unparsed).toMatchObject({ ok: true, via: "fetch" });
    expect(calls.filter((c) => c.url === FIRECRAWL_SCRAPE_URL)).toHaveLength(1);

    calls = stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL ? text("no", 502) : text("gone", 404)
    );
    const missing = await readSource("https://example.org/a", ctxFor(), {
      parse,
      fallback: { url: "https://example.org/p", onNotFound: true },
    });
    expect(missing).toMatchObject({ ok: false, reason: "http", status: 404 });
    expect(calls).toHaveLength(2);
  });

  it("never calls Firecrawl for a source with no fallback, with no key, or past the run cap", async () => {
    let calls = stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL
        ? okMarkdown("# should not be asked")
        : text("blocked", 429)
    );
    expect(
      await readSource("https://example.org/j", ctxFor(), {
        parse: jsonParser((b) => b),
      })
    ).toMatchObject({ ok: false, reason: "http", status: 429 });
    expect(calls.map((c) => c.url)).toEqual(["https://example.org/j"]);

    calls = stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL
        ? okMarkdown("# should not be asked")
        : text("a long enough body")
    );
    const noKeyCtx = ctxFor(new FirecrawlGate(undefined, 2, 20));
    const noKey = await readSource("https://example.org/a", noKeyCtx, {
      parse,
      fallback: { url: "https://example.org/p" },
    });
    expect(noKey).toMatchObject({
      ok: true,
      via: "fetch",
      status: 200,
      value: "a long enough body",
    });
    expect(calls.map((c) => c.url)).toEqual(["https://example.org/a"]);
    expect(noKeyCtx.firecrawl.used).toBe(0);

    const spent = gate("k", 1);
    spent.take();
    calls = stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL
        ? okMarkdown("# should not be asked")
        : text("blocked", 403)
    );
    const capped = await readSource("https://example.org/a", ctxFor(spent), {
      parse,
      fallback: { url: "https://example.org/p" },
    });
    expect(capped).toMatchObject({ ok: false, reason: "http", status: 403 });
    expect(calls.map((c) => c.url)).toEqual(["https://example.org/a"]);
    expect(spent.used).toBe(1);
  });

  it("treats a scraped error page as a miss, however much text it has", async () => {
    stubFetch((url) =>
      url === FIRECRAWL_SCRAPE_URL
        ? okMarkdown("# Page not found, with plenty of text around it", 404)
        : text("gone", 404)
    );
    const r = await readSource("https://example.org/a", ctxFor(), {
      parse,
      fallback: { url: "https://example.org/p" },
    });
    expect(r).toMatchObject({ ok: false, reason: "http", status: 404 });
  });

  it("does not scrape when the stored day cap refuses the reservation", async () => {
    const calls = stubFetch(() => text("a long enough body"));
    const spent = new FirecrawlGate("k", 2, 1, async () => false);
    const r = await readSource("https://example.org/a", ctxFor(spent), {
      parse,
      fallback: { url: "https://example.org/p" },
    });
    expect(r).toMatchObject({ ok: true, via: "fetch" });
    expect(calls.map((c) => c.url)).toEqual(["https://example.org/a"]);
  });

  it("stops at the budget and does not fetch", async () => {
    const calls = stubFetch(() => text("a long enough body"));
    const ctx = ctxFor(gate(), 1);
    await readSource("https://example.org/a", ctx, { parse });
    const second = await readSource("https://example.org/b", ctx, { parse });
    expect(second).toMatchObject({ ok: false, reason: "budget" });
    expect(calls).toHaveLength(1);
  });

  it("drops a response over 2.5 MB", async () => {
    stubFetch(() => text("x".repeat(2_600_000)));
    const r = await readSource("https://example.org/a", ctxFor(), { parse });
    expect(r).toMatchObject({ ok: false, reason: "too-large" });
  });
});

describe("one paper's sweep", () => {
  const HTML_URL = "https://arxiv.org/html/2612.05429";
  const PDF_URL = "https://arxiv.org/pdf/2612.05429";
  const POST = "2130621090518974743";
  const HF_CARD =
    "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/";
  const FIGURE_HTML = fixture("arxiv-html-2612.11222.txt").replace(
    "</article>",
    `<figure class="ltx_figure"><img src="2612.05429v3/overview.png" class="ltx_graphics" width="476" height="200" alt="Refer to caption"><figcaption class="ltx_caption">Figure 1: Overview.</figcaption></figure></article>`
  );
  const PDF_MARKDOWN = [
    "# Title",
    "## 1 Introduction",
    "a".repeat(1000),
    "## 2 Method",
    "b".repeat(1000),
    "## 3 Results",
    "c".repeat(1000),
  ].join("\n");

  function everything(): Handler {
    return (url, init) => {
      if (url === FIRECRAWL_SCRAPE_URL) {
        const target = JSON.parse(String(init?.body)).url as string;
        if (target === PDF_URL) return okMarkdown(PDF_MARKDOWN);
        if (target.startsWith("https://github.com/"))
          return okMarkdown(fixture("readme-2612.11222.txt"));
        return text("no", 404);
      }
      if (url.startsWith("https://huggingface.co/api/papers/"))
        return text(fixture("hf-paper-2612.05429.json"));
      if (url.startsWith("https://paperswithcode.co/api/v1/papers/"))
        return text(fixture("pwc-paper-2612.05429.json"));
      if (url === HTML_URL) return text(fixture("arxiv-html-2612.11222.txt"));
      if (url.startsWith("https://raw.githubusercontent.com/"))
        return text(fixture("readme-2612.11222.txt"));
      if (url.startsWith("https://api.fxtwitter.com/2/thread/"))
        return text(fixture("fx-thread-ubm.json"));
      if (url.endsWith("/raw/main/README.md"))
        return text(fixture("model-card-vidu-s3.txt"));
      if (url.startsWith(HF_CARD)) return text("no card", 404);
      throw new Error(`unexpected ${url}`);
    };
  }
  const ref = {
    paperId: "2612.05429",
    arxivId: "2612.05429",
    authors: [],
    xPostIds: [POST],
  };
  const deps = { pace: async () => undefined };

  it("finds every kind in 7 subrequests (the last a HEAD for the card) and records where each came from", async () => {
    const calls = stubFetch(everything());
    const d = await gatherDossier(ref, gate(), deps);
    expect(d.rows.map((r) => r.kind).sort()).toEqual([
      "fulltext",
      "hf",
      "model-card",
      "pwc",
      "repo",
      "x",
    ]);
    expect(d.subrequests).toBe(7);
    expect(calls).toHaveLength(7);
    expect(calls[6]).toMatchObject({
      url: `${HF_CARD}2612.05429.png`,
      init: { method: "HEAD" },
    });
    expect(d.rows.find((r) => r.kind === "x")?.attached).toBe(true);
    expect(d.rows.find((r) => r.kind === "fulltext")).toMatchObject({
      via: "firecrawl",
      url: PDF_URL,
    });
    expect(d.rows.find((r) => r.kind === "repo")).toMatchObject({
      via: "firecrawl",
      url: "https://github.com/shengshu-ai/Vidu-S3",
    });
    expect(calls.some((c) => c.url === HTML_URL)).toBe(false);
    expect(
      calls.some((c) => c.url.startsWith("https://raw.githubusercontent.com/"))
    ).toBe(false);
    expect(d.rows.find((r) => r.kind === "model-card")?.url).toBe(
      "https://huggingface.co/GensPI/Vidu-S3"
    );
    const body = arxivFullText(fixture("arxiv-html-2612.11222.txt")).sections[0]
      .text;
    expect(JSON.stringify(d.rows)).not.toContain(body.slice(0, 60));
  });

  it("asks Firecrawl first, so a missing HTML page and a blocked README are never fetched", async () => {
    const calls = stubFetch((url, init) => {
      if (url === HTML_URL) return text("not found", 404);
      if (url.startsWith("https://raw.githubusercontent.com/"))
        return text("blocked", 403);
      return everything()(url, init);
    });
    const d = await gatherDossier(ref, gate(), deps);
    expect(calls.some((c) => c.url === HTML_URL)).toBe(false);
    expect(
      calls.some((c) => c.url.startsWith("https://raw.githubusercontent.com/"))
    ).toBe(false);
    expect(calls.filter((c) => c.url === FIRECRAWL_SCRAPE_URL)).toHaveLength(2);
    expect(d.subrequests).toBe(7);
    expect(d.firecrawl).toBe(2);
    expect(d.rows.find((r) => r.kind === "fulltext")).toMatchObject({
      via: "firecrawl",
      url: PDF_URL,
    });
    expect(d.rows.find((r) => r.kind === "repo")?.via).toBe("firecrawl");
  });

  it("falls back to the plain fetch when Firecrawl fails and still stops at 8", async () => {
    const calls = stubFetch((url, init) =>
      url === FIRECRAWL_SCRAPE_URL ? text("down", 503) : everything()(url, init)
    );
    const d = await gatherDossier(ref, gate(), deps);
    expect(calls.filter((c) => c.url === FIRECRAWL_SCRAPE_URL)).toHaveLength(2);
    expect(calls.some((c) => c.url === HTML_URL)).toBe(true);
    expect(
      calls.some((c) => c.url.startsWith("https://raw.githubusercontent.com/"))
    ).toBe(true);
    expect(calls.length).toBe(8);
    expect(d.subrequests).toBe(8);
    expect(d.firecrawl).toBe(2);
    expect(d.rows.find((r) => r.kind === "fulltext")).toMatchObject({
      via: "fetch",
      url: HTML_URL,
    });
    expect(d.rows.find((r) => r.kind === "repo")?.via).toBe("fetch");
  });

  it("never passes the cap: a smaller budget skips the last kinds and says so", async () => {
    const calls = stubFetch(everything());
    const d = await gatherDossier(ref, gate(), deps, 4);
    expect(calls.length).toBeLessThanOrEqual(4);
    expect(d.coverage["model-card"].note).toBe("skipped: budget");
    expect(d.coverage.x.note).toBe("skipped: budget");
    expect(d.rows.map((r) => r.kind).sort()).toEqual([
      "fulltext",
      "hf",
      "pwc",
      "repo",
    ]);
  });

  it("reads no thread when no source links one, and says so", async () => {
    stubFetch(everything());
    const d = await gatherDossier({ ...ref, xPostIds: [] }, gate(), deps);
    expect(d.coverage.x).toEqual({
      found: 0,
      note: "no link to a thread in any source",
    });
    expect(d.subrequests).toBe(6);
  });

  describe("thumbnail", () => {
    const withHtml =
      (html: string, card: Response): Handler =>
      (url, init) =>
        url === HTML_URL
          ? text(html)
          : url.startsWith(HF_CARD)
            ? card
            : everything()(url, init);

    it("takes the figure from the HTML fetch when Firecrawl is not configured, with no extra request", async () => {
      const calls = stubFetch(withHtml(FIGURE_HTML, text("", 200)));
      const d = await gatherDossier(
        ref,
        new FirecrawlGate(undefined, 2, 20),
        deps
      );
      expect(d.thumbnail).toEqual({
        url: "https://arxiv.org/html/2612.05429v3/overview.png",
        source: "figure",
      });
      expect(d.subrequests).toBe(6);
      expect(calls.some((c) => c.url.startsWith(HF_CARD))).toBe(false);
      expect(calls.some((c) => c.url === FIRECRAWL_SCRAPE_URL)).toBe(false);
      expect(d.rows.find((r) => r.kind === "fulltext")?.via).toBe("fetch");
    });

    it("falls to the Hugging Face card when the page has no figure and the card exists", async () => {
      stubFetch(
        withHtml(
          fixture("arxiv-html-2612.11222.txt"),
          new Response(null, { headers: { "content-type": "image/png" } })
        )
      );
      const d = await gatherDossier(ref, gate(), deps);
      expect(d.thumbnail).toEqual({
        url: `${HF_CARD}2612.05429.png`,
        source: "hf",
      });
    });

    it("falls to the repo's social preview when Hugging Face has no card", async () => {
      stubFetch(everything());
      const d = await gatherDossier(ref, gate(), deps);
      expect(d.thumbnail).toEqual({
        url: "https://opengraph.githubassets.com/1/shengshu-ai/Vidu-S3",
        source: "repo",
      });
    });

    it("spends no HEAD once the budget is gone, and still has the repo card", async () => {
      const calls = stubFetch(everything());
      const d = await gatherDossier(ref, gate(), deps, 4);
      expect(calls.some((c) => c.url.startsWith(HF_CARD))).toBe(false);
      expect(d.thumbnail?.source).toBe("repo");
    });

    it("has no thumbnail for a paper with no figure, no card and no repo", async () => {
      stubFetch((url) =>
        url.startsWith("https://huggingface.co/api/papers/")
          ? text("{}", 404)
          : url.startsWith("https://raw.githubusercontent.com/")
            ? text("gone", 404)
            : url.startsWith("https://paperswithcode.co")
              ? text("{}", 404)
              : url === HTML_URL
                ? text(fixture("arxiv-html-2612.11222.txt"))
                : text("nope", 404)
      );
      const d = await gatherDossier({ ...ref, xPostIds: [] }, gate(), deps);
      expect(d.thumbnail).toBeNull();
    });
  });

  it("keeps the other sources when one answers with an error", async () => {
    stubFetch((url, init) =>
      url.startsWith("https://paperswithcode.co")
        ? text("busy", 429)
        : everything()(url, init)
    );
    const d = await gatherDossier(ref, gate(), deps);
    expect(d.coverage.pwc.note).toBe("http 429");
    expect(d.rows.map((r) => r.kind)).toContain("hf");
  });
});
