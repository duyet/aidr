import { describe, expect, it } from "vitest";
import { hnDiscussionUrl, publisherHost } from "./publisher-host";

describe("publisherHost", () => {
  it("strips www and returns the hostname", () => {
    expect(publisherHost("https://www.theverge.com/ai/123")).toBe(
      "theverge.com"
    );
  });

  it("returns null for missing or invalid URLs", () => {
    expect(publisherHost(null)).toBeNull();
    expect(publisherHost("not a url")).toBeNull();
  });
});

describe("hnDiscussionUrl", () => {
  it("keeps a Hacker News comment page and drops the article", () => {
    expect(
      hnDiscussionUrl("https://news.ycombinator.com/item?id=50922254")
    ).toBe("https://news.ycombinator.com/item?id=50922254");
    expect(
      hnDiscussionUrl("https://www.reuters.com/business/story")
    ).toBeNull();
    expect(hnDiscussionUrl("https://news.ycombinator.com/")).toBeNull();
  });
});
