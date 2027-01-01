import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluateHealth, type HealthInput } from "../health.js";
import { callAnyrouter } from "../llm/call.js";
import { routeRepo } from "../owner-alerts.js";
import {
  chainRefusedByCheck,
  PAPER_COPY_TRIES_PER_DAY,
  paperGateReason,
  paperPrompt,
  paperTriesToday,
  shouldCountPaperAttempt,
} from "../paper-of-day.js";
import { sanitizeError } from "../telemetry-safe.js";
import type { Env } from "../types.js";

const NOW = Date.parse("2027-01-01T08:00:00Z");
const HOUR = 3_600_000;

function health(tasks: HealthInput["llm"]["tasks"]): HealthInput {
  const total = tasks.reduce((n, t) => n + t.total, 0);
  const ok = tasks.reduce((n, t) => n + t.ok, 0);
  return {
    nowMs: NOW,
    localHour: 14,
    steps: [{ name: "tldr", action: "generated" }],
    telegramLastPostMs: { telegram: NOW - HOUR },
    llm: {
      total,
      failed: total - ok,
      rateLimited: tasks.reduce((n, t) => n + t.rateLimited, 0),
      tasks,
    },
    history: [],
  };
}

const quiet = {
  task: "score",
  total: 20,
  ok: 20,
  rateLimited: 0,
  models: [{ model: "openai/gpt-6-luna", total: 20, failed: 0, statuses: {} }],
};

describe("a refused answer is not a provider outage", () => {
  it("names the check and the reason, and files it on our repo", () => {
    const [issue] = evaluateHealth(
      health([
        quiet,
        {
          task: "paper",
          total: 6,
          ok: 0,
          rateLimited: 0,
          refusals: ["Refused by our check: English word left: abstract"],
          models: [
            {
              model: "openai/gpt-6-luna",
              total: 2,
              failed: 2,
              statuses: { invalid_response: 2 },
            },
            {
              model: "openai/gpt-5.6-luna",
              total: 2,
              failed: 2,
              statuses: { invalid_response: 2 },
            },
            {
              model: "google/gemma-latest",
              total: 2,
              failed: 2,
              statuses: { invalid_response: 2 },
            },
          ],
        },
      ])
    );
    expect(issue?.key).toBe("check-refused:paper");
    expect(issue?.title).toBe("LLM paper refused by our check");
    expect(issue?.detail).toContain("English word left: abstract");
    expect(issue?.detail).not.toContain("chain down");
    expect(issue && routeRepo(issue)).toBe("duyet/aidr");
  });

  it("keeps the chain-down wording when a provider actually failed", () => {
    const [issue] = evaluateHealth(
      health([
        quiet,
        {
          task: "tldr",
          total: 3,
          ok: 0,
          rateLimited: 0,
          models: [
            {
              model: "openai/gpt-6-luna",
              total: 3,
              failed: 3,
              statuses: { "502": 3 },
            },
          ],
        },
      ])
    );
    expect(issue?.title).toBe("LLM tldr chain down");
    expect(issue?.detail).toBe(
      "All 3 tldr attempts failed this run (openai/gpt-6-luna: 502×3)"
    );
    expect(issue && routeRepo(issue)).toBe("duyet/anyrouter");
  });

  it("stays a provider alert when a refusal is mixed with an outage", () => {
    const [issue] = evaluateHealth(
      health([
        quiet,
        {
          task: "tldr",
          total: 4,
          ok: 0,
          rateLimited: 0,
          models: [
            {
              model: "openai/gpt-6-luna",
              total: 2,
              failed: 2,
              statuses: { invalid_response: 1, "502": 1 },
            },
            {
              model: "google/gemma-latest",
              total: 2,
              failed: 2,
              statuses: { invalid_response: 2 },
            },
          ],
        },
      ])
    );
    expect(issue?.title).toBe("LLM tldr chain down");
    expect(issue?.detail).toBe(
      "All 4 tldr attempts failed this run (openai/gpt-6-luna: 502×1 invalid_response×1, google/gemma-latest: invalid_response×2)"
    );
  });
});

describe("sanitizeError", () => {
  it("keeps our reason and does not call it a provider failure", () => {
    expect(sanitizeError("check refused: English word left: abstract")).toEqual(
      {
        message: "Refused by our check: English word left: abstract",
        code: "invalid_response",
        status: null,
      }
    );
  });
});

describe("the next model hears the reason", () => {
  const env = {
    ANYROUTER_BASE_URL: "https://anyrouter.test/v1",
    ANYROUTER_API_KEY: "test-key",
  } as Env;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("appends the check's reason to the next request, not the same prompt", async () => {
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(String(init?.body));
        const content = bodies.length === 1 ? "no" : "yes";
        const sse = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`;
        return new Response(sse, { status: 200 });
      })
    );
    const out = await callAnyrouter(
      env,
      [{ role: "user", content: "Explain the paper." }],
      {
        modelSpec: "openai/gpt-6-luna,google/gemma-latest",
        accept: (raw) => (raw === "yes" ? true : "English word left: abstract"),
      }
    );
    expect(out.content).toBe("yes");
    const first = JSON.parse(bodies[0] ?? "{}") as {
      messages: Array<{ content: string }>;
    };
    const second = JSON.parse(bodies[1] ?? "{}") as {
      messages: Array<{ content: string }>;
    };
    expect(first.messages.at(-1)?.content).toBe("Explain the paper.");
    expect(second.messages.at(-1)?.content).toContain(
      "Your previous answer was refused: English word left: abstract"
    );
  });
});

describe("paper copy retries", () => {
  it("puts the saved reason on the next prompt", () => {
    const prompt = paperPrompt(
      "A title",
      "An abstract.",
      "vi: English word left: abstract"
    );
    expect(prompt).toContain(
      "Your previous answer was refused: vi: English word left: abstract"
    );
    expect(paperPrompt("A title", "An abstract.")).not.toContain(
      "Your previous answer was refused"
    );
  });

  it("stops after two check-refusals the same UTC day and still retries an outage", () => {
    const recent = {
      has_en: 0,
      has_vi: 0,
      updated_at: NOW - 2 * HOUR,
      copy_tries: PAPER_COPY_TRIES_PER_DAY,
      tries_at: NOW - HOUR,
    };
    expect(paperGateReason(recent, NOW)).toBe(
      "explanation still missing; no more tries today"
    );
    expect(
      paperGateReason({ ...recent, copy_tries: 0, tries_at: null }, NOW)
    ).toBeNull();
    expect(paperTriesToday(NOW - 25 * HOUR, 2, NOW)).toBe(0);
  });

  it("does not spend the daily cap on a provider outage with no copy", () => {
    expect(shouldCountPaperAttempt({ copy: null, providerFailure: true })).toBe(
      false
    );
    expect(
      shouldCountPaperAttempt({
        copy: {
          en: null,
          vi: null,
          rejected: ["vi: English word left: abstract"],
        },
        providerFailure: false,
      })
    ).toBe(true);
  });

  it("tells a check-only chain from a chain that hit the provider", () => {
    expect(
      chainRefusedByCheck(
        new Error(
          "anyrouter chain exhausted: openai/a: check refused: English word left: abstract | google/b: check refused: English word left: abstract"
        )
      )
    ).toBe(true);
    expect(
      chainRefusedByCheck(
        new Error(
          "anyrouter chain exhausted: openai/a: check refused: English word left: abstract | google/b: anyrouter request failed: 502"
        )
      )
    ).toBe(false);
  });
});
