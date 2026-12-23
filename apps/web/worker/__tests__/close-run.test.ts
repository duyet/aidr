import type { WorkflowStep } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

const report = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../bugsink.js", async (original) => ({
  ...(await original<typeof import("../bugsink.js")>()),
  reportPipelineException: report,
}));

const { closeRun } = await import("../ingest/close-run.js");
const { CLOSE_RUN_STEP } = await import("../ingest/context.js");

const OVERLOADED = new Error(
  "D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window."
);
const row = {
  id: "run-1",
  startedAt: 1,
  finishedAt: 2,
  itemsFetched: 3,
  itemsNew: 4,
  error: null,
  statsJson: "{}",
};

/** A step that retries as the engine does, without the waits. */
const step = {
  do: async (
    _name: string,
    config: typeof CLOSE_RUN_STEP,
    fn: () => Promise<unknown>
  ) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (error) {
        if (attempt >= config.retries.limit) throw error;
      }
    }
  },
} as unknown as WorkflowStep;

function overloadedFor(attempts: number) {
  const run = vi.fn(async () => {
    if (run.mock.calls.length <= attempts) throw OVERLOADED;
    return { success: true, meta: { changes: 1 } };
  });
  return {
    run,
    db: { prepare: () => ({ bind: () => ({ run, first: vi.fn() }) }) },
  };
}

afterEach(() => {
  report.mockClear();
  vi.restoreAllMocks();
});

describe("closeRun", () => {
  it("writes the run row once", async () => {
    const { run, db } = overloadedFor(0);
    await closeRun(step, db, row);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("retries past an overload and reports nothing", async () => {
    const { run, db } = overloadedFor(2);
    await closeRun(step, db, row);
    expect(run).toHaveBeenCalledTimes(3);
    expect(report).not.toHaveBeenCalled();
  });

  it("waits longer than D1's 10 second window between tries", () => {
    expect(CLOSE_RUN_STEP.retries.delay).toBeGreaterThan(10_000);
  });

  it("makes one last plain write when the step gives up, and never throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { run, db } = overloadedFor(100);
    await expect(closeRun(step, db, row)).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledTimes(CLOSE_RUN_STEP.retries.limit + 2);
    expect(report).toHaveBeenCalledOnce();
  });
});
