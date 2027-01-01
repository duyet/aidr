#!/usr/bin/env node
// Daily sign-in check. Uses the same probe as an upload (broker, else the
// direct refresh token). A dead sign-in opens or updates one issue and exits
// 1. A working sign-in closes that issue. Issue #962 has a different title, so
// it is never selected, edited, or closed.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  ownerLine,
  probeYoutubeSignIn,
} from "../../../.agents/skills/aidr-youtube-upload/bin/yt-signin.mjs";

export const ISSUE_TITLE = "YouTube refresh token needs re-minting";

/** The check's issue: exact title, oldest number. A different title (#962) does not match. */
export function ownIssue(issues) {
  return (
    issues
      .filter((issue) => issue.title === ISSUE_TITLE)
      .sort((a, b) => a.number - b.number)[0] ?? null
  );
}

/** @returns {{ action: "open" | "update" | "close" | "none", number?: number }} */
export function issueDecision(issues, dead) {
  const own = ownIssue(issues);
  if (!dead)
    return own ? { action: "close", number: own.number } : { action: "none" };
  if (own) return { action: "update", number: own.number };
  return { action: "open" };
}

export function issueBody(sign) {
  const how =
    sign.mode === "broker"
      ? "The check asked the token broker, which is how an upload signs in when the broker is configured."
      : sign.mode === "direct"
        ? "The check refreshed the direct token, which is how an upload signs in when the broker is not configured."
        : "The check found neither a broker nor a direct refresh token.";
  return `${ownerLine(sign)}\n\n${how}\n\nThis is the one issue for the sign-in check. It closes when sign-in works. #962 tracks the missing videos and is not this issue.`;
}

/**
 * @param {{ env: NodeJS.ProcessEnv, fetch?: typeof fetch, repo: string, issues: { list: Function, create: Function, update: Function, close: Function } }} opts
 */
export async function runTokenCheck({ env, fetch: fetchImpl, repo, issues }) {
  if (!repo) throw new Error("GITHUB_REPOSITORY is not set");
  const sign = await probeYoutubeSignIn(env, fetchImpl);
  const dead = sign.outcome !== "ok";
  const line = dead ? ownerLine(sign) : `YouTube sign-in ok (${sign.mode})`;
  let decision = { action: "none" };
  try {
    decision = issueDecision(await issues.list(repo), dead);
    const body = issueBody(sign);
    if (decision.action === "open")
      await issues.create({ repo, title: ISSUE_TITLE, body });
    else if (decision.action === "update")
      await issues.update({ repo, number: decision.number, body });
    else if (decision.action === "close")
      await issues.close({
        repo,
        number: decision.number,
        comment: "YouTube sign-in works again.",
      });
  } catch {
    // A failed issue write must not hide the sign-in line, or print gh's output.
    return {
      exitCode: 1,
      line: dead ? line : `${line}, but its issue could not be updated`,
      decision,
    };
  }
  return { exitCode: dead ? 1 : 0, line, decision };
}

function gh(args) {
  const result = spawnSync("gh", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`gh ${args[0]} ${args[1]} failed`);
  return result.stdout;
}

function withFile(text, run) {
  const dir = mkdtempSync(join(tmpdir(), "yt-token-"));
  try {
    const file = join(dir, "body.txt");
    writeFileSync(file, text);
    return run(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function ghIssues() {
  return {
    async list(repo) {
      const out = gh([
        "issue",
        "list",
        "--repo",
        repo,
        "--state",
        "open",
        "--limit",
        "50",
        "--search",
        `in:title "${ISSUE_TITLE}"`,
        "--json",
        "number,title",
      ]);
      const parsed = JSON.parse(out || "[]");
      return Array.isArray(parsed) ? parsed : [];
    },
    async create({ repo, title, body }) {
      withFile(body, (file) =>
        gh([
          "issue",
          "create",
          "--repo",
          repo,
          "--title",
          title,
          "--label",
          "bug",
          "--body-file",
          file,
        ])
      );
    },
    async update({ repo, number, body }) {
      withFile(body, (file) =>
        gh([
          "issue",
          "edit",
          String(number),
          "--repo",
          repo,
          "--body-file",
          file,
        ])
      );
    },
    async close({ repo, number, comment }) {
      gh([
        "issue",
        "close",
        String(number),
        "--repo",
        repo,
        "--comment",
        comment,
      ]);
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const result = await runTokenCheck({
      env: process.env,
      repo: process.env.GITHUB_REPOSITORY,
      issues: ghIssues(),
    });
    if (result.exitCode) console.error(result.line);
    else console.log(result.line);
    process.exit(result.exitCode);
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "YouTube token check failed"
    );
    process.exit(1);
  }
}
