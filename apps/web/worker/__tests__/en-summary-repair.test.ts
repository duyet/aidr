/**
 * Runs `summarizeEnglish` through the real chain with only `fetch` stubbed.
 * A batch of rows the guard rejects used to fail `accept` on every model,
 * which logged `invalid_response` and raised llm-task-failing:summarize
 * while the provider was answering fine.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { shortenViDrafts, summarizeEnglish } from "../llm/translate.js";
import { shortenToCap, VI_SUMMARY_MAX_CHARS } from "../summary-budget.js";
import type { Env } from "../types.js";

const env = {
  ANYROUTER_API_KEY: "k",
  ANYROUTER_TRANSLATE_MODEL: "test/head,test/fallback",
} as Env;

const item = {
  i: 0,
  title: "Acme ships Orbit",
  summary: "Orbit cuts latency by 40 percent for every Acme customer.",
};
const good = "Orbit cuts latency by 40 percent for customers.";
const long = `Orbit cuts latency by 40 percent ${"for every customer ".repeat(12)}today.`;

/** Answers each call with the next summary; returns the request bodies. */
function stubModel(...summaries: string[]): string[] {
  const bodies: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      bodies.push(init.body);
      const content = JSON.stringify({
        results: [{ i: 0, summary: summaries[bodies.length - 1] }],
      });
      const event = { choices: [{ delta: { content } }] };
      return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`);
    })
  );
  return bodies;
}

describe("summarizeEnglish rejected rows", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the same model again with the reason and keeps the repaired row", async () => {
    const bodies = stubModel(long, good);
    const out = await summarizeEnglish(env, [item]);

    expect(out.results).toEqual([{ i: 0, summary: good }]);
    expect(out.rejected).toEqual([]);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toContain("sentences of at most 200 in all");
    expect(bodies[1]).toContain("sentences of at most 200 in all");
    expect(JSON.parse(bodies[1] ?? "").model).toBe("test/head");
  });

  it("reports a row that fails twice instead of failing the chain", async () => {
    const bodies = stubModel(long, long);
    const out = await summarizeEnglish(env, [item]);

    expect(out.results).toEqual([]);
    expect(out.rejected).toEqual([
      { i: 0, issues: [expect.stringContaining("at most 200")] },
    ]);
    expect(bodies).toHaveLength(2);
  });

  it("takes an empty summary as the answer: no fallback, no repair", async () => {
    const bodies = stubModel("");
    const out = await summarizeEnglish(env, [item]);

    expect(out.rejected).toEqual([{ i: 0, issues: ["empty"] }]);
    expect(bodies).toHaveLength(1);
  });
});

/** Overshoots production saw after the cap went to 200 (54e7fec0): the model
 * wrote 202 to 297 characters, the retry with reasons came back as long, and
 * the row stayed queued run after run (196d679a, five runs). */
describe("summarizeEnglish over-budget answers after the retry", () => {
  afterEach(() => vi.unstubAllGlobals());

  const source = {
    i: 0,
    title: "Acme ships Orbit",
    summary:
      "Orbit cuts latency by 40 percent for every Acme customer. It reaches 12 regions in March.",
  };
  const first =
    "Orbit cuts latency by 40 percent for every Acme customer, the company said on Tuesday.";
  const second =
    "It reaches 12 regions in March and keeps the current price for paid teams.";
  const over202 = `${first} It reaches 12 regions in March, and the price stays the same for all teams that are on the paid annual plans today.`;
  const over297 = `${first} ${second} Acme says the 40 percent cut comes from a new cache layer that sits in front of each model call and needs no code changes at all, ever.`;

  it("keeps the first sentence of a 202-character answer instead of rejecting the row", async () => {
    expect(over202).toHaveLength(202);
    const bodies = stubModel(over202, over202);
    const out = await summarizeEnglish(env, [source]);

    expect(bodies).toHaveLength(2);
    expect(out.results).toEqual([{ i: 0, summary: first }]);
    expect(out.rejected).toEqual([]);
  });

  it("cuts a 297-character answer at the last sentence end within 200", async () => {
    expect(over297).toHaveLength(297);
    const bodies = stubModel(over297, over297);
    const out = await summarizeEnglish(env, [source]);

    expect(bodies).toHaveLength(2);
    expect(out.results).toEqual([{ i: 0, summary: `${first} ${second}` }]);
    expect(out.results[0]?.summary.length).toBeLessThanOrEqual(200);
  });

  it("prefers the retry's answer and shortens only after the retry", async () => {
    const bodies = stubModel(over297, over202);
    const out = await summarizeEnglish(env, [source]);

    expect(bodies).toHaveLength(2);
    expect(out.results).toEqual([{ i: 0, summary: first }]);
  });

  it("keeps the reject when the first sentence alone is over the cap", async () => {
    const run = `Orbit cuts latency by 40 percent ${"for every customer ".repeat(10)}today.`;
    const longFirst = `${run} It reaches 12 regions in March.`;
    expect(run.length).toBeGreaterThan(200);
    stubModel(longFirst, longFirst);
    const out = await summarizeEnglish(env, [source]);

    expect(out.results).toEqual([]);
    expect(out.rejected).toEqual([
      { i: 0, issues: [expect.stringContaining("at most 200")] },
    ]);
  });

  it("keeps the reject when the sentence left only repeats the headline", async () => {
    const repeat = `Acme ships Orbit. It reaches 12 regions in March ${"for every customer ".repeat(9)}today.`;
    expect(repeat.length).toBeGreaterThan(200);
    stubModel(repeat, repeat);
    const out = await summarizeEnglish(env, [source]);

    expect(out.results).toEqual([]);
    expect(out.rejected).toHaveLength(1);
  });

  it("keeps the numbers gate on the shortened text", async () => {
    const wrongNumber = `Orbit cuts latency by 45 percent for every Acme customer, the company said on Tuesday. ${over297.slice(first.length + 1)}`;
    stubModel(wrongNumber, wrongNumber);
    const out = await summarizeEnglish(env, [source]);

    expect(out.results).toEqual([]);
    expect(out.rejected).toHaveLength(1);
  });
});

describe("shortenToCap", () => {
  it("returns text already in budget as is", () => {
    expect(shortenToCap("One fact. Two facts.", 200)).toBe(
      "One fact. Two facts."
    );
  });

  it("drops a third sentence even when the text fits the cap", () => {
    expect(shortenToCap("One fact. Two facts. Three facts.", 200)).toBe(
      "One fact. Two facts."
    );
  });

  it("never cuts mid-sentence: null when the first sentence is over the cap", () => {
    expect(
      shortenToCap(`${"word ".repeat(50)}end. Short one.`, 200)
    ).toBeNull();
    expect(shortenToCap("word ".repeat(50), 200)).toBeNull();
  });

  it("splits before a Vietnamese sentence that starts with Đ", () => {
    const a = `Acme ra mắt Orbit, giúp giảm 40% độ trễ cho mọi khách hàng ${"của hãng ".repeat(14)}trên toàn cầu.`;
    const vi = `${a} Đây là bản cập nhật lớn nhất của Orbit kể từ khi ra mắt, và giá vẫn giữ nguyên.`;
    expect(vi.length).toBeGreaterThan(VI_SUMMARY_MAX_CHARS);
    expect(a.length).toBeLessThanOrEqual(VI_SUMMARY_MAX_CHARS);
    expect(shortenToCap(vi, VI_SUMMARY_MAX_CHARS)).toBe(a);
  });
});

describe("shortenViDrafts", () => {
  const en =
    "Orbit cuts latency by 40 percent for every Acme customer, the company said on Tuesday. It reaches 12 regions in March and keeps the current price for paid teams.";
  const item = { i: 0, title: "Acme ships Orbit", summary: en, enSummary: en };
  const first =
    "Orbit giúp giảm 40% độ trễ cho mọi khách hàng của Acme, theo thông báo của hãng hôm thứ Ba. Orbit có mặt tại 12 khu vực vào tháng 3 và giữ nguyên giá cho các nhóm trả phí.";
  const row = (summary: string) => ({
    i: 0,
    title: "Acme ra mắt Orbit",
    summary,
    tokens: 0,
    model: "test/head",
  });

  it("keeps the leading whole sentences of a draft still over 230 characters", () => {
    const long = `${first} Đây là bản cập nhật lớn nhất của Orbit kể từ khi ra mắt, theo hãng.`;
    expect(long.length).toBeGreaterThan(VI_SUMMARY_MAX_CHARS);
    const [out] = shortenViDrafts([item], [row(long)], false, []);
    expect(out?.summary).toBe(first);
  });

  it("leaves a draft whose first sentence alone is over the cap", () => {
    const long = `Orbit giúp giảm 40% độ trễ ${"cho mọi khách hàng ".repeat(12)}của Acme. Orbit có mặt tại 12 khu vực.`;
    const [out] = shortenViDrafts([item], [row(long)], false, []);
    expect(out?.summary).toBe(long);
  });
});
