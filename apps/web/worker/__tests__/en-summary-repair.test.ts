/**
 * Runs `summarizeEnglish` through the real chain with only `fetch` stubbed.
 * A batch of rows the guard rejects used to fail `accept` on every model,
 * which logged `invalid_response` and raised llm-task-failing:summarize
 * while the provider was answering fine.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { summarizeEnglish } from "../llm/translate.js";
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
const long = `Orbit cuts latency by 40 percent ${"for every customer ".repeat(8)}today.`;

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
    expect(bodies[0]).not.toContain("write one sentence of at most 140");
    expect(bodies[1]).toContain("write one sentence of at most 140");
    expect(JSON.parse(bodies[1] ?? "").model).toBe("test/head");
  });

  it("reports a row that fails twice instead of failing the chain", async () => {
    const bodies = stubModel(long, long);
    const out = await summarizeEnglish(env, [item]);

    expect(out.results).toEqual([]);
    expect(out.rejected).toEqual([
      { i: 0, issues: [expect.stringContaining("at most 140")] },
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
