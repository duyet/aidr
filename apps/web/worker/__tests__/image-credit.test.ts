import { describe, expect, it } from "vitest";
import { imageCredit } from "../image-credit";

describe("imageCredit", () => {
  it("credits a CDN file to the blog whose path shares the file name", () => {
    expect(
      imageCredit({
        picture:
          "https://storage.googleapis.com/gweb-uniblog-publish-prod/images/gemini-decision-2__key-art.width-1300.png",
        article: "https://www.techmeme.com/261215/p43",
        sources: [
          "https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-decision-2/",
          "https://deepmind.google/blog/gemini-decision-2-a-frontier-decision-model/",
        ],
      })
    ).toBe("blog.google");
  });

  it("credits a Twitter CDN file to the account, not the status id", () => {
    expect(
      imageCredit({
        picture: "https://pbs.twimg.com/media/abc.jpg",
        article: "https://www.techmeme.com/x",
        sources: ["https://x.com/Cloudflare/status/1234567890"],
      })
    ).toBe("x.com/Cloudflare");
  });

  it("credits a picture on the publisher's own site to that site", () => {
    expect(
      imageCredit({
        picture: "https://blog.google/images/gemini.png",
        article: "https://blog.google/gemini",
        sources: [],
      })
    ).toBe("blog.google");
  });

  it("does not invent a CDN host when nothing else is known", () => {
    expect(
      imageCredit({
        picture: "https://storage.googleapis.com/bucket/plain.png",
        article: "https://pbs.twimg.com/media/abc.jpg",
        sources: [],
      })
    ).toBeNull();
  });
});
