import type { WorkflowStep } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { bindSentry } from "../bugsink";
import type { RunStepInfo } from "../run-stats.js";
import { safeStep } from "../workflow-step.js";

bindSentry({ SENTRY_DSN: "https://key@bugs.example/1" });

function stepFailingWith(error: unknown) {
  return {
    do: async () => {
      throw error;
    },
  } as unknown as WorkflowStep;
}

const INTERRUPTIONS = [
  [
    "Durable Object reset because its code was updated.",
    "durable object code updated",
  ],
  [
    "Attempt failed due to internal workflows error",
    "internal workflows error",
  ],
  ["Execution timed out after 240000ms", "step timed out"],
  [
    "Connection closed: this Durable Object instance is no longer active. Reconnect or retry the request.",
    "durable object instance went away",
  ],
] as const;

describe("safeStep engine interruptions", () => {
  it.each(INTERRUPTIONS)(
    "records %s on the run's step line and returns the fallback",
    async (message, reason) => {
      const steps: RunStepInfo[] = [];
      const fetchMock = vi.fn(async () => new Response("ok"));
      vi.stubGlobal("fetch", fetchMock);
      vi.spyOn(console, "warn").mockImplementation(() => {});

      const result = await safeStep(
        stepFailingWith(new Error(message)),
        "tldr",
        { generated: false } as const,
        async () => ({ generated: true }),
        { steps }
      );

      expect(result).toEqual({ generated: false });
      expect(steps).toEqual([{ name: "tldr", action: "interrupted", reason }]);
      expect(fetchMock).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    }
  );

  it("records an interruption that arrived as a plain object", async () => {
    const steps: RunStepInfo[] = [];
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await safeStep(
      stepFailingWith({
        name: "Error",
        message: "Execution timed out after 240000ms",
      }),
      "score",
      [],
      async () => ["never"],
      { steps }
    );

    expect(steps).toEqual([
      { name: "score", action: "interrupted", reason: "step timed out" },
    ]);
  });

  it("still returns the fallback when no step line was passed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      await safeStep(
        stepFailingWith(
          new Error("Attempt failed due to internal workflows error")
        ),
        "tldr",
        "fallback",
        async () => "value"
      )
    ).toBe("fallback");
  });

  it("reports a real step failure instead of recording an interruption", async () => {
    const steps: RunStepInfo[] = [];
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    await safeStep(
      stepFailingWith(new Error("D1_ERROR: no such table: items")),
      "write-d1",
      undefined,
      async () => undefined,
      { steps }
    );

    expect(steps).toEqual([
      {
        name: "write-d1",
        action: "failed",
        reason: expect.any(String),
      },
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it("records a failed step line when the fallback stands in for the result", async () => {
    const steps: RunStepInfo[] = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok"))
    );

    const result = await safeStep(
      stepFailingWith(new Error("D1_ERROR: database is locked")),
      "load-sources",
      [] as string[],
      async () => ["a"],
      { steps }
    );

    expect(result).toEqual([]);
    expect(steps).toEqual([
      {
        name: "load-sources",
        action: "failed",
        reason: expect.any(String),
      },
    ]);
    vi.unstubAllGlobals();
  });

  it("leaves a provider outage off the step line", async () => {
    const steps: RunStepInfo[] = [];
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await safeStep(
      stepFailingWith(
        new Error("anyrouter chain exhausted: a/b: anyrouter request timed out")
      ),
      "translate",
      "fallback",
      async () => "value",
      { steps }
    );

    expect(steps).toEqual([]);
  });

  it("warns instead of reporting when the model chain is exhausted", async () => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await safeStep(
      stepFailingWith(
        new Error("anyrouter chain exhausted: a/b: anyrouter request timed out")
      ),
      "translate",
      "fallback",
      async () => "value"
    );

    expect(result).toBe("fallback");
    expect(warn).toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("still rethrows an interruption for a rethrowing step", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      safeStep(
        stepFailingWith(
          new Error("Attempt failed due to internal workflows error")
        ),
        "notify",
        { sent: { telegram: 0 } },
        async () => ({ sent: { telegram: 1 } }),
        { rethrowErrors: true }
      )
    ).rejects.toThrow("internal workflows error");
  });
});
