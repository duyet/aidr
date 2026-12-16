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

  it("credits a mirrored tweet file to the account in the status id", () => {
    expect(
      imageCredit({
        picture:
          "https://static.marketbrief.now/story-media/2132280676263026901/EafwgivgrYVijWAu-large.jpg",
        article:
          "https://marketbrief.now/ai/tesla-integrates-grok-ai-bots-into-vehicles",
        sources: [
          "https://x.com/SawyerMerritt/status/2132253126686110085",
          "https://x.com/elonmusk/status/2132280676263026901",
        ],
      })
    ).toBe("x.com/elonmusk");
  });

  it("credits a publisher image subdomain to the posting site", () => {
    expect(
      imageCredit({
        picture: "https://images.ft.com/photo.jpg",
        article: "https://www.ft.com/content/oracle-refund",
        sources: ["https://marketbrief.now/earnings/oracle"],
      })
    ).toBe("ft.com");
  });

  it("leaves a picture on the publisher's own site alone", () => {
    expect(
      imageCredit({
        picture: "https://the-decoder.com/wp-content/uploads/story.png",
        article: "https://the-decoder.com/story",
        sources: [],
      })
    ).toBe("the-decoder.com");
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
