import { describe, expect, it } from "vitest";
import {
  hfThumbUrl,
  isThumbSourceUrl,
  paperInitials,
  paperThumbPath,
  paperTileColor,
  repoThumbUrl,
  thumbRank,
} from "./paper-thumb";

const FIGURE = "https://arxiv.org/html/2508.02739v1/img/Overview.png";

describe("isThumbSourceUrl: the only addresses the proxy fetches", () => {
  it("accepts an arXiv HTML figure, the Hugging Face paper card and a GitHub social preview", () => {
    expect(isThumbSourceUrl(FIGURE)).toBe(true);
    expect(isThumbSourceUrl(hfThumbUrl("2612.05429"))).toBe(true);
    expect(isThumbSourceUrl(repoThumbUrl("shengshu-ai/Vidu-S3"))).toBe(true);
  });

  it.each([
    ["another host", "https://evil.example/html/2508.02739v1/a.png"],
    ["http", "http://arxiv.org/html/2508.02739v1/a.png"],
    ["a port", "https://arxiv.org:8443/html/2508.02739v1/a.png"],
    ["credentials", "https://user:pw@arxiv.org/html/2508.02739v1/a.png"],
    [
      "an arXiv page that is not under /html/<id>v<n>/",
      "https://arxiv.org/pdf/2508.02739",
    ],
    ["a query string", `${FIGURE}?x=1`],
    [
      "a Hugging Face path that is not a paper card",
      "https://cdn-thumbnails.huggingface.co/social-thumbnails/models/a.png",
    ],
    [
      "a lookalike host",
      "https://arxiv.org.evil.example/html/2508.02739v1/a.png",
    ],
    ["nothing", null],
    ["garbage", "not a url"],
  ])("rejects %s", (_name, url) => {
    expect(isThumbSourceUrl(url)).toBe(false);
  });
});

describe("paperThumbPath", () => {
  it("is a root-relative proxy path whose version follows the source", () => {
    const a = paperThumbPath("2508.02739", FIGURE);
    const b = paperThumbPath("2508.02739", hfThumbUrl("2508.02739"));
    expect(a).toMatch(/^\/api\/paper-thumb\/2508\.02739\?v=[0-9a-f]{8}$/);
    expect(b).not.toBe(a);
    expect(paperThumbPath("2508.02739", FIGURE)).toBe(a);
  });

  it("is null without a paper id, a stored address or a safe one", () => {
    expect(paperThumbPath(null, FIGURE)).toBeNull();
    expect(paperThumbPath("2508.02739", null)).toBeNull();
    expect(paperThumbPath("../etc", FIGURE)).toBeNull();
    expect(
      paperThumbPath("2508.02739", "https://evil.example/a.png")
    ).toBeNull();
  });
});

describe("the fallback order", () => {
  it("ranks the figure over the Hugging Face card over the repo card", () => {
    expect(thumbRank("figure")).toBeLessThan(thumbRank("hf"));
    expect(thumbRank("hf")).toBeLessThan(thumbRank("repo"));
  });

  it("refuses a repo name that could escape the GitHub path", () => {
    expect(repoThumbUrl("a/b/../c")).toBeNull();
    expect(repoThumbUrl("acme/widget")).toBe(
      "https://opengraph.githubassets.com/1/acme/widget"
    );
  });
});

describe("the tile that stands in for a missing picture", () => {
  it("is the first letters of the first two words of the title", () => {
    expect(paperInitials("CausalViT: A Native Causal Vision Encoder")).toBe(
      "CA"
    );
    expect(paperInitials("Seoul Drive Model")).toBe("SD");
    expect(paperInitials("Cảnh báo sớm")).toBe("CB");
    expect(paperInitials("Single")).toBe("S");
    expect(paperInitials("  ::  ")).toBe("?");
  });

  it("keeps the same color for the same paper", () => {
    expect(paperTileColor("2612.05429")).toEqual(paperTileColor("2612.05429"));
    expect(paperTileColor(null)).toEqual(paperTileColor(undefined));
  });
});
