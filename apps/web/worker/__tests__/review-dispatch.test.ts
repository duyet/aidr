import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchEditionReview } from "../review-agent/dispatch.js";

const FINISHED_AT = Date.parse("2026-12-15T18:00:00Z");
const DAY = "2026-12-16";
const DISPATCH_URL =
  "https://api.github.com/repos/duyet/aidr/actions/workflows/claude-review.yml/dispatches";
const HOUR = 60 * 60 * 1000;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function db(rows: { day: string; started_at: number }[]) {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              expect(sql).toContain("agent_runs");
              expect(sql).toContain("started_at");
              const day = args[0];
              const cutoff = args[1];
              if (typeof cutoff !== "number") return null;
              return (
                rows.find(
                  (row) => row.day === day && row.started_at > cutoff
                ) ?? null
              );
            },
          };
        },
      };
    },
  };
}

function env(over: Record<string, unknown> = {}) {
  return {
    DB: db([]),
    CLAUDE_AGENT_ENABLED: "true",
    GITHUB_REVIEW_DISPATCH_TOKEN: "tok",
    ...over,
  } as unknown as Parameters<typeof dispatchEditionReview>[0];
}

describe("dispatchEditionReview", () => {
  it("does not fetch when the token is missing or the agent is off", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const quiet = {
      prepare() {
        throw new Error("D1 should not be read");
      },
    };
    await dispatchEditionReview(
      env({
        DB: quiet,
        GITHUB_REVIEW_DISPATCH_TOKEN: undefined,
      }),
      FINISHED_AT
    );
    await dispatchEditionReview(
      env({ DB: quiet, GITHUB_REVIEW_DISPATCH_TOKEN: "  " }),
      FINISHED_AT
    );
    await dispatchEditionReview(
      env({ DB: quiet, CLAUDE_AGENT_ENABLED: "false" }),
      FINISHED_AT
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not fetch when a review for that day started within 8 hours", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await dispatchEditionReview(
      env({
        DB: db([{ day: DAY, started_at: FINISHED_AT - HOUR }]),
      }),
      FINISHED_AT
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("posts one dispatch for the ICT day the run finished", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    await dispatchEditionReview(
      env({
        DB: db([
          { day: "2026-12-15", started_at: FINISHED_AT - HOUR },
          { day: DAY, started_at: FINISHED_AT - 9 * HOUR },
        ]),
        CLAUDE_AGENT_MODE: "apply",
      }),
      FINISHED_AT
    );
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DISPATCH_URL);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tok");
    expect(headers.Accept).toBe("application/vnd.github+json");
    expect(JSON.parse(String(init.body))).toEqual({
      ref: "master",
      inputs: { date: DAY, mode: "apply" },
    });
  });

  it("sends propose unless the mode is apply", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    await dispatchEditionReview(
      env({ CLAUDE_AGENT_MODE: "yolo" }),
      FINISHED_AT
    );
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body)).inputs).toEqual({
      date: DAY,
      mode: "propose",
    });
  });

  it("logs a failed kick and does not throw", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      })
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      dispatchEditionReview(env(), FINISHED_AT)
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("network down"));
  });
});

describe("claude-review workflow", () => {
  const yml = readFileSync(
    new URL("../../../../.github/workflows/claude-review.yml", import.meta.url),
    "utf8"
  );

  it("wakes three times a day and still passes the day the Worker sends", () => {
    expect(yml).toContain("workflow_dispatch:");
    expect(yml).toContain("schedule:");
    expect(yml).toContain("0 1,9,17 * * *");
    expect(yml).toContain("github.event_name == 'schedule' && 'apply'");
    expect(yml).not.toContain("10 18 * * *");
    expect(yml).toContain("CLAUDE_AGENT_DATE: $" + "{{ inputs.date }}");
    expect(yml).toContain("not a code review");
  });
});
