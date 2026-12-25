import { describe, expect, it } from "vitest";
import { parseDeepSeekUpdates } from "../sources/deepseek.js";

const HTML = `
<h2 id="date-2026-12-14">Date: 2026-12-14<a href="#date-2026-12-14">​</a></h2>
<h3 id="deepseek-v41-flash-1214-update">DeepSeek-V4.1-Flash-1214 Update<a href="#deepseek-v41-flash-1214-update">​</a></h3>
<p>The new model is live.</p>
<h2 id="date-2026-10-17">Date: 2026-10-17</h2>
<h3 id="opening-search">Opening up the in-house search API​</h3>
<h3 id="flash-1017">DeepSeek-V4.1-Flash-1017 Update</h3>
<h2>Not a date</h2>
<h3 id="skip-me">Should not be ingested</h3>
`;

describe("parseDeepSeekUpdates", () => {
  it("reads one item per dated release heading", () => {
    const items = parseDeepSeekUpdates(HTML);
    expect(items.map((item) => item.title)).toEqual([
      "DeepSeek-V4.1-Flash-1214 Update",
      "Opening up the in-house search API",
      "DeepSeek-V4.1-Flash-1017 Update",
    ]);
    expect(items[0]).toMatchObject({
      url: "https://api-docs.deepseek.com/updates/#deepseek-v41-flash-1214-update",
    });
    expect(items[0].publishedAt).toBe(Date.UTC(2026, 11, 14));
    expect(items[1].publishedAt).toBe(Date.UTC(2026, 9, 17));
    expect(items[2].publishedAt).toBe(Date.UTC(2026, 9, 17));
  });
});
