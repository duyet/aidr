import { describe, expect, it } from "vitest";
import { parseBflBlog } from "../sources/bfl.js";

const HTML = `
<nav><a href="/blog/flux-3-1">FLUX 3.1 Image</a></nav>
<a aria-label="Read blog post: Introducing FLUX 3.1 Video" href="/blog/flux-3-1-video">
  <h2>Introducing FLUX 3.1 Video</h2>
  <time dateTime="2026-12-09T00:00:00.000Z">December 9, 2026</time>
</a>
<a href="/blog/undated" aria-label="Read blog post: No date yet"><h2>No date yet</h2></a>
`;

describe("parseBflBlog", () => {
  it("reads a card label and datetime, and ignores a nav link", () => {
    const items = parseBflBlog(HTML);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      url: "https://bfl.ai/blog/flux-3-1-video",
      title: "Introducing FLUX 3.1 Video",
    });
    expect(items[0].publishedAt).toBe(Date.parse("2026-12-09T00:00:00.000Z"));
  });
});
