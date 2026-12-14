import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SubrequestBudget } from "./read-source.js";
import {
  firstArxivFigure,
  hfThumbExists,
  pickThumbnail,
  type ThumbInputs,
} from "./thumbnail.js";

const fixture = (id: string) =>
  readFileSync(
    path.join(__dirname, "__fixtures__", `arxiv-html-head-${id}.txt`),
    "utf8"
  );
const page = (id: string) => `https://arxiv.org/html/${id}`;

/** An arXiv HTML page with the given body inside its article. */
const article = (body: string) =>
  `<html><body><article class="ltx_document">${body}</article><img alt="[LOGO]" src="data:image/png;base64,AAAA"></body></html>`;
const img = (src: string, w: number | null, h: number | null, extra = "") =>
  `<img src="${src}" class="ltx_graphics ${extra}"${w === null ? "" : ` width="${w}" height="${h}"`} alt="Refer to caption">`;
const figure = (inner: string, klass = "ltx_figure") =>
  `<figure class="${klass}">${inner}<figcaption class="ltx_caption">Figure 1: x</figcaption></figure>`;

describe("firstArxivFigure on real arXiv pages (heads of the live HTML, 2026-12-14)", () => {
  it("skips the title-block logo and returns the overview diagram (2508.02739)", () => {
    expect(firstArxivFigure(fixture("2508.02739"), page("2508.02739"))).toBe(
      "https://arxiv.org/html/2508.02739v1/img/Overview.png"
    );
  });

  it("skips three affiliation logos before the first figure (2612.18627)", () => {
    expect(firstArxivFigure(fixture("2612.18627"), page("2612.18627"))).toBe(
      "https://arxiv.org/html/2612.18627v1/lento_overview.png"
    );
  });

  it("skips the 15 px globe, github and mail icons of the author line (2612.17172)", () => {
    expect(firstArxivFigure(fixture("2612.17172"), page("2612.17172"))).toBe(
      "https://arxiv.org/html/2612.17172v1/fig_teaser.png"
    );
  });
});

describe("firstArxivFigure rules", () => {
  const id = "2612.00001";
  const at = (src: string) => `${id}v1/${src}`;

  it("rejects a banner by its aspect ratio and a logo by its size", () => {
    const html = article(
      img(at("template_header.png"), 476, 35) +
        img(at("badge2.png"), 80, 80) +
        figure(img(at("pipeline.png"), 476, 184))
    );
    expect(firstArxivFigure(html, page(id))).toBe(
      `https://arxiv.org/html/${id}v1/pipeline.png`
    );
  });

  it("rejects an image named logo or icon even when it is big", () => {
    const html = article(
      figure(img(at("figures/logos/lab.png"), 300, 300)) +
        figure(img(at("lab_logo.png"), 300, 300)) +
        figure(img(at("method.png"), 300, 200))
    );
    expect(firstArxivFigure(html, page(id))).toContain("method.png");
  });

  it("takes an image LaTeXML could not measure (1 by 1) only inside a captioned figure", () => {
    const unmeasured = img(at("overview.png"), 1, 1);
    expect(firstArxivFigure(article(figure(unmeasured)), page(id))).toContain(
      "overview.png"
    );
    expect(firstArxivFigure(article(unmeasured), page(id))).toBeNull();
    expect(
      firstArxivFigure(article(figure(unmeasured, "ltx_table")), page(id))
    ).toBeNull();
  });

  it("takes an uncaptioned teaser that has a real size", () => {
    expect(
      firstArxivFigure(article(img(at("teaser.png"), 598, 299)), page(id))
    ).toContain("teaser.png");
  });

  it("skips a missing image, an inline data image, an SVG and a PDF", () => {
    const html = article(
      `<img src="" class="ltx_graphics ltx_missing ltx_missing_image" alt="Refer to caption">` +
        img("data:image/png;base64,AAAA", 300, 300) +
        img(at("plot.svg"), 300, 300) +
        img(at("plot.pdf"), 300, 300)
    );
    expect(firstArxivFigure(html, page(id))).toBeNull();
  });

  it("ignores the site chrome around the article", () => {
    const html = `<html><body><img src="/static/base/1.0.1/images/funders/simons-foundation.png" width="300" height="300"><article class="ltx_document">${figure(img(at("a.png"), 300, 200))}</article></body></html>`;
    expect(firstArxivFigure(html, page(id))).toContain(`${id}v1/a.png`);
  });

  it("returns null for a page that is not an arXiv article", () => {
    expect(firstArxivFigure("<html>not found</html>", page(id))).toBeNull();
  });

  it("never returns an address the proxy would refuse", () => {
    const html = article(
      figure(img("https://evil.example/x.png", 300, 200)) +
        figure(img("//evil.example/y.png", 300, 200))
    );
    expect(firstArxivFigure(html, page(id))).toBeNull();
  });
});

describe("pickThumbnail", () => {
  const base: ThumbInputs = {
    arxivId: "2612.00001",
    figure: null,
    onHf: true,
    repo: "acme/widget",
    probeHf: async () => true,
  };

  it("prefers the figure and never spends the HEAD", async () => {
    const probeHf = vi.fn(async () => true);
    const thumb = await pickThumbnail({
      ...base,
      figure: "https://arxiv.org/html/2612.00001v1/a.png",
      probeHf,
    });
    expect(thumb).toEqual({
      url: "https://arxiv.org/html/2612.00001v1/a.png",
      source: "figure",
    });
    expect(probeHf).not.toHaveBeenCalled();
  });

  it("falls to the Hugging Face card when there is no figure", async () => {
    expect(await pickThumbnail(base)).toEqual({
      url: "https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/2612.00001.png",
      source: "hf",
    });
  });

  it("falls to the repo card when Hugging Face has no card", async () => {
    expect(
      await pickThumbnail({ ...base, probeHf: async () => false })
    ).toEqual({
      url: "https://opengraph.githubassets.com/1/acme/widget",
      source: "repo",
    });
  });

  it("does not look for a Hugging Face card of a paper it has no page for", async () => {
    const probeHf = vi.fn(async () => true);
    const thumb = await pickThumbnail({ ...base, onHf: false, probeHf });
    expect(thumb?.source).toBe("repo");
    expect(probeHf).not.toHaveBeenCalled();
  });

  it("returns null with no figure, no card and no repo, so the clients draw the tile", async () => {
    expect(
      await pickThumbnail({ ...base, probeHf: async () => false, repo: null })
    ).toBeNull();
  });
});

describe("hfThumbExists", () => {
  it("is true for an image answer, false for 404, and spends one subrequest each time", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push(`${init?.method} ${String(input)}`);
        return String(input).endsWith("2612.00001.png")
          ? new Response(null, { headers: { "content-type": "image/png" } })
          : new Response("nope", { status: 404 });
      })
    );
    const budget = new SubrequestBudget(2);
    expect(await hfThumbExists("2612.00001", budget)).toBe(true);
    expect(await hfThumbExists("2612.00002", budget)).toBe(false);
    expect(await hfThumbExists("2612.00001", budget)).toBe(false);
    expect(budget.used).toBe(2);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatch(
      /^HEAD https:\/\/cdn-thumbnails\.huggingface\.co\//
    );
    vi.unstubAllGlobals();
  });
});
