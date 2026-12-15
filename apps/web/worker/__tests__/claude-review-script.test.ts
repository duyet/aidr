import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { planReviewRun } from "../review-agent/run-config.js";

const script = fileURLToPath(
  new URL("../../scripts/claude-review.ts", import.meta.url)
);
const tsx = createRequire(import.meta.url).resolve("tsx/cli");

describe("claude-review script", () => {
  it("skips cleanly, exit 0 and no request, when no key is set", () => {
    const run = spawnSync(process.execPath, [tsx, script], {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NEWS_ADMIN_TOKEN: "set",
        AIDR_BASE_URL: "http://127.0.0.1:9",
      },
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(run.status).toBe(0);
    expect(run.stdout.trim()).toBe("skipped: no key");
  }, 70_000);

  it("reviews yesterday's Asia/Ho_Chi_Minh day by default, propose-only", () => {
    const plan = planReviewRun(
      {
        CLAUDE_CODE_OAUTH_TOKEN: "t",
        NEWS_ADMIN_TOKEN: "a",
        GITHUB_RUN_ID: "77",
      },
      Date.parse("2026-12-14T18:10:00Z")
    );
    expect(plan).toMatchObject({
      kind: "run",
      runId: "gh-77",
      day: "2026-12-14",
      mode: "propose",
      model: "claude-sonnet-5-5",
      auth: { CLAUDE_CODE_OAUTH_TOKEN: "t" },
    });
  });

  it("uses the OIDC access token ahead of a stored API key", () => {
    const plan = planReviewRun(
      {
        ANTHROPIC_AUTH_TOKEN: "oidc",
        ANTHROPIC_API_KEY: "k",
        NEWS_ADMIN_TOKEN: "a",
      },
      0
    );
    expect(plan).toMatchObject({
      kind: "run",
      auth: { ANTHROPIC_AUTH_TOKEN: "oidc" },
    });
  });

  it("fails loud on a key without the admin token or with a bad mode", () => {
    expect(planReviewRun({ ANTHROPIC_API_KEY: "k" }, 0)).toMatchObject({
      kind: "error",
    });
    expect(
      planReviewRun(
        {
          ANTHROPIC_API_KEY: "k",
          NEWS_ADMIN_TOKEN: "a",
          CLAUDE_AGENT_MODE: "yolo",
        },
        0
      )
    ).toMatchObject({ kind: "error" });
  });
});
