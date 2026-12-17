import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  formatKickCommand,
  planKick,
  reviewDates,
} from "../../scripts/review-kick.js";
import {
  pendingContentFixes,
  planReviewRun,
} from "../review-agent/run-config.js";
import {
  REVIEW_BUILTIN_TOOLS,
  REVIEW_DISALLOWED_TOOLS,
  REVIEW_SKILLS,
} from "../review-agent/session.js";

const script = fileURLToPath(
  new URL("../../scripts/claude-review.ts", import.meta.url)
);
const kickScript = fileURLToPath(
  new URL("../../scripts/review-kick.ts", import.meta.url)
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

  it("keeps only this run's accepted fixes the run is allowed to write", () => {
    const actions = [
      { id: 1, run_id: "gh-1", kind: "summary_fix", status: "proposed" },
      { id: 2, run_id: "gh-1", kind: "rank_feedback", status: "proposed" },
      { id: 3, run_id: "gh-1", kind: "summary_fix", status: "applied" },
      { id: 4, run_id: "gh-2", kind: "summary_fix", status: "proposed" },
    ];
    expect(pendingContentFixes(actions, "gh-1", ["summary_fix"])).toEqual([
      actions[0],
    ]);
  });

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

  it("gives the session read tools and the review skills", () => {
    expect([...REVIEW_BUILTIN_TOOLS]).toEqual([
      "Bash",
      "Read",
      "Grep",
      "Glob",
      "WebSearch",
      "WebFetch",
    ]);
    expect([...REVIEW_SKILLS]).toEqual([
      "aidr-edition-review",
      "aidr-unslop",
      "aidr-vi-translation",
      "aidr-content-review",
      "aidr-content-review-verify",
    ]);
    expect([...REVIEW_DISALLOWED_TOOLS]).toEqual([
      "Edit",
      "Write",
      "NotebookEdit",
    ]);
    const source = readFileSync(script, "utf8");
    expect(source).toContain('settingSources: ["project"]');
    expect(source).toContain("skills: [...REVIEW_SKILLS]");
    expect(source).toContain("cwd: REPO_ROOT");
    expect(source).not.toContain('skills: "all"');
    expect(source).not.toContain("mkdtempSync");
  });
});

describe("review-kick dates", () => {
  it("lists the days ending on a date", () => {
    expect(reviewDates("2026-12-15", 3)).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
    ]);
    expect(planKick(["--days", "3"], "2026-12-15").dates).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
    ]);
    expect(
      planKick(["--date", "2026-12-01", "--days", "2"], "2026-12-15")
    ).toMatchObject({
      date: "2026-12-01",
      days: 2,
      mode: "propose",
      dates: ["2026-11-30", "2026-12-01"],
    });
    expect(planKick(["--date", "2026-12-15"], "2026-01-01")).toMatchObject({
      date: "2026-12-15",
      days: 1,
      mode: "propose",
      dates: ["2026-12-15"],
    });
    expect(
      planKick(["--apply", "--date", "2026-12-15"], "2026-12-15").mode
    ).toBe("apply");
    expect(formatKickCommand(planKick(["--days", "3"], "2026-12-15"))).toBe(
      'gh workflow run "Claude review" --ref master -f date=2026-12-15 -f days=3 -f mode=propose'
    );
  });

  it("throws when days is 0 or 15, or the date is not a day", () => {
    expect(() => reviewDates("2026-12-15", 0)).toThrow(/1 to 14/);
    expect(() => reviewDates("2026-12-15", 15)).toThrow(/1 to 14/);
    expect(() => reviewDates("2026-13-01", 1)).toThrow(/YYYY-MM-DD/);
    expect(() => planKick(["--days", "0"], "2026-12-15")).toThrow(/1 to 14/);
    expect(() => planKick(["--date", "15-12-2026"], "2026-12-15")).toThrow(
      /YYYY-MM-DD/
    );
  });

  it("exits 1 on a bad day count and does not call gh", () => {
    const run = spawnSync(process.execPath, [tsx, kickScript, "--days", "0"], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(run.status).toBe(1);
    expect(run.stdout).not.toContain("gh workflow");
    expect(run.stderr).toContain("1 to 14");
  }, 70_000);
});
