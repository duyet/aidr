import { afterEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  result: null as Record<string, unknown> | null,
}));

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  async *query() {
    if (!session.result) throw new Error("session died");
    yield { type: "result", ...session.result };
  },
}));

/** Runs the script against a fake server; returns the MCP tools it called. */
async function runReview(
  result: Record<string, unknown> | null
): Promise<string[]> {
  session.result = result;
  const called: string[] = [];
  vi.stubEnv("ANTHROPIC_API_KEY", "set");
  vi.stubEnv("NEWS_ADMIN_TOKEN", "set");
  vi.stubEnv("CLAUDE_AGENT_MODE", "apply");
  vi.stubEnv("GITHUB_RUN_ID", "1");
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (!url.endsWith("/api/mcp")) {
      return Response.json({
        actions: [
          { id: 7, run_id: "gh-1", kind: "summary_fix", status: "proposed" },
        ],
      });
    }
    const { name } = JSON.parse(init?.body ?? "{}").params;
    called.push(name);
    const payload = {
      auto_apply: ["summary_fix"],
      daily_cap: 10,
      actions: {},
    };
    return Response.json({
      result: { content: [{ text: JSON.stringify(payload) }] },
    });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.resetModules();
  await import("../../scripts/claude-review.js");
  await vi.waitFor(() =>
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^tool calls:/))
  );
  return called;
}

describe("claude-review leftover apply", () => {
  const exitCode = process.exitCode;

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("writes leftover proposals after a run that succeeded", async () => {
    expect(
      await runReview({ subtype: "success", is_error: false, result: "report" })
    ).toEqual(["start_agent_run", "apply_fix", "finish_agent_run"]);
  });

  it.each([
    ["ran out of turns", { subtype: "error_max_turns", is_error: true }],
    ["ended in an API error", { subtype: "success", is_error: true }],
    ["crashed", null],
  ])("writes nothing after a run that %s", async (_, result) => {
    expect(await runReview(result)).toEqual([
      "start_agent_run",
      "finish_agent_run",
    ]);
  });
});
