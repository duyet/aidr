#!/usr/bin/env tsx
/**
 * Content review of one AI;DR edition (ALGORITHM.md "Review agent"),
 * run by .github/workflows/claude-review.yml. Not a code review.
 *
 *   pnpm --filter @aidr/web exec tsx scripts/claude-review.ts
 *
 * Env: ANTHROPIC_AUTH_TOKEN (the GitHub Actions OIDC exchange), or
 * ANTHROPIC_API_KEY, or CLAUDE_CODE_OAUTH_TOKEN. With none of those set
 * the script prints "skipped: no key" and exits 0. Also NEWS_ADMIN_TOKEN,
 * and optional
 * CLAUDE_AGENT_MODE (propose | apply, default propose), CLAUDE_AGENT_DATE
 * (YYYY-MM-DD, default yesterday in Asia/Ho_Chi_Minh), CLAUDE_AGENT_MODEL,
 * AIDR_BASE_URL, GITHUB_RUN_ID.
 *
 * The model gets the aidr MCP tools the server allows a review session, plus
 * Bash, Read, Grep, Glob, WebSearch and WebFetch so it can follow the
 * edition-review, unslop, Vietnamese, and content-review skills. Edit, Write
 * and NotebookEdit are disallowed. Content
 * changes stay on propose_fix and apply_fix. Lessons from earlier reports are
 * read back from /api/admin/agent/review and put in the prompt. cwd is the
 * repo root and settingSources is project, so those skills load from
 * .claude/skills. Actions logs on a public repo are public, so this prints
 * only ids, counts, tool names and cost; the report goes to D1 through
 * finish_agent_run.
 */
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Options,
  query,
  type SDKResultMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { standingLessons } from "../worker/review-agent/memory";
import {
  pendingContentFixes,
  planReviewRun,
  REVIEW_EFFORT,
  REVIEW_MAX_BUDGET_USD,
  REVIEW_MAX_TURNS,
  REVIEW_MONTHLY_BUDGET_USD,
} from "../worker/review-agent/run-config";
import {
  REVIEW_BUILTIN_TOOLS,
  REVIEW_DISALLOWED_TOOLS,
  REVIEW_SKILLS,
} from "../worker/review-agent/session";
import {
  AGENT_RUN_HEADER,
  AGENT_TOOL_NAMES,
} from "../worker/review-agent/tools";

const PROMPT_PATH = fileURLToPath(
  new URL("../worker/review-agent/claude-review-prompt.md", import.meta.url)
);
/** apps/web/scripts, three levels up: the repo root. */
const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);
const MCP_NAME = "aidr";

async function monthSpent(
  baseUrl: string,
  adminToken: string
): Promise<number | null> {
  try {
    const res = await fetch(`${baseUrl}/api/admin/agent/review?limit=1`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { month_cost_usd?: unknown };
    const cost = Number(body.month_cost_usd);
    return Number.isFinite(cost) ? cost : null;
  } catch {
    return null;
  }
}

async function pastLessons(
  baseUrl: string,
  adminToken: string
): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/api/admin/agent/review?limit=8`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    if (!res.ok) return [];
    const body = (await res.json()) as {
      runs?: { report?: string | null }[];
    };
    return standingLessons((body.runs ?? []).map((run) => run.report));
  } catch {
    return [];
  }
}

async function applyLeftoverFixes(
  baseUrl: string,
  adminToken: string,
  runId: string,
  kinds: readonly string[],
  operator: (name: string, args: Record<string, unknown>) => Promise<unknown>
): Promise<void> {
  let actions: {
    id: number;
    run_id: string;
    kind: string;
    status: string;
  }[] = [];
  try {
    const res = await fetch(`${baseUrl}/api/admin/agent/review?limit=8`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    if (!res.ok) {
      console.log("leftover apply skipped: review list unavailable");
      return;
    }
    const body = (await res.json()) as { actions?: typeof actions };
    actions = body.actions ?? [];
  } catch {
    console.log("leftover apply skipped: review list unavailable");
    return;
  }
  const pending = pendingContentFixes(actions, runId, kinds);
  for (const fix of pending) {
    try {
      await operator("apply_fix", { id: fix.id, run_id: runId });
      console.log(`applied leftover ${fix.kind} ${fix.id}`);
    } catch {
      console.log(`leftover apply refused ${fix.kind} ${fix.id}`);
    }
  }
}

async function main(): Promise<number> {
  const plan = planReviewRun(process.env, Date.now());
  if (plan.kind === "skip") {
    console.log(`skipped: ${plan.reason}`);
    return 0;
  }
  if (plan.kind === "error") {
    console.error(`claude-review: ${plan.reason}`);
    return 1;
  }

  const { baseUrl, adminToken } = plan;
  const spent = await monthSpent(baseUrl, adminToken);
  if (
    spent !== null &&
    spent + REVIEW_MAX_BUDGET_USD > REVIEW_MONTHLY_BUDGET_USD
  ) {
    console.log(
      `skipped: month spend $${spent.toFixed(2)} leaves no room under $${REVIEW_MONTHLY_BUDGET_USD}`
    );
    return 0;
  }
  let rpcId = 0;
  async function operator(name: string, args: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/api/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      result?: { content?: { text?: string }[]; isError?: boolean };
    } | null;
    const text = body?.result?.content?.[0]?.text;
    if (!res.ok || !text || body?.result?.isError) {
      throw new Error(`${name} failed (HTTP ${res.status})`);
    }
    return JSON.parse(text) as Record<string, unknown>;
  }

  const started = await operator("start_agent_run", {
    run_id: plan.runId,
    day: plan.day,
    mode: plan.mode,
    model: plan.model,
  });
  const autoApply = (started.auto_apply as string[]) ?? [];
  const left =
    Number(started.daily_cap) - Number(started.applied_last_24h ?? 0);
  console.log(
    `run ${plan.runId}: ${plan.mode} review of ${plan.day} on ${plan.model}, auto-apply [${autoApply.join(",")}]`
  );

  const lessons = await pastLessons(baseUrl, adminToken);
  console.log(`lessons: ${lessons.length}`);
  const prompt = [
    `Review the AI;DR edition of ${plan.day} in English and Vietnamese.`,
    "Follow the aidr-edition-review skill. Cover every pass before you stop.",
    autoApply.length && left > 0
      ? `This run must apply each accepted ${autoApply.join(", ")} with apply_fix right after propose_fix accepts it. ${left} applies are left in the daily cap. A proposal you leave unapplied is still written after you stop, while the cap and the unchanged-text check hold.`
      : "This run is propose-only: never call apply_fix or decide_reader_reports.",
    lessons.length
      ? `Lessons from earlier reviews. Follow them. Do not repeat one already here.\n${lessons.map((lesson) => `- ${lesson}`).join("\n")}`
      : "No lessons from earlier reviews yet.",
    "End with the report your instructions describe, including the Lessons section.",
  ].join("\n\n");

  const options: Options = {
    model: plan.model,
    effort: REVIEW_EFFORT,
    maxTurns: REVIEW_MAX_TURNS,
    maxBudgetUsd: REVIEW_MAX_BUDGET_USD,
    systemPrompt: readFileSync(PROMPT_PATH, "utf8"),
    tools: [...REVIEW_BUILTIN_TOOLS],
    allowedTools: [
      ...REVIEW_BUILTIN_TOOLS,
      ...AGENT_TOOL_NAMES.map((name) => `mcp__${MCP_NAME}__${name}`),
    ],
    disallowedTools: [...REVIEW_DISALLOWED_TOOLS],
    permissionMode: "dontAsk",
    settingSources: ["project"],
    skills: [...REVIEW_SKILLS],
    strictMcpConfig: true,
    persistSession: false,
    cwd: REPO_ROOT,
    mcpServers: {
      [MCP_NAME]: {
        type: "http",
        url: `${plan.baseUrl}/api/mcp`,
        headers: {
          Authorization: `Bearer ${plan.adminToken}`,
          [AGENT_RUN_HEADER]: plan.runId,
        },
      },
    },
    // Replaces the inherited environment: the admin token never reaches the
    // Claude Code process, only the MCP header above.
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? tmpdir(),
      ...plan.auth,
    },
  };

  let result: SDKResultMessage | null = null;
  const toolCalls = new Map<string, number>();
  let crashed = false;
  try {
    for await (const message of query({ prompt, options })) {
      if (message.type === "assistant") {
        for (const block of message.message.content) {
          if (block.type === "tool_use") {
            toolCalls.set(block.name, (toolCalls.get(block.name) ?? 0) + 1);
          }
        }
      }
      if (message.type === "system" && message.subtype === "init") {
        const server = message.mcp_servers.find((s) => s.name === MCP_NAME);
        const tools = message.tools.filter((t) =>
          t.startsWith(`mcp__${MCP_NAME}__`)
        ).length;
        console.log(
          `mcp ${MCP_NAME}: ${server?.status ?? "missing"}, ${tools} tools; built-in: ${message.tools.filter((t) => !t.startsWith("mcp__")).join(" ")}`
        );
      }
      if (message.type === "result") result = message;
    }
  } catch (error) {
    crashed = result === null;
    console.error(
      `claude-review: session ended with ${error instanceof Error ? error.name : "an error"}`
    );
  }

  const ok = result?.subtype === "success" && !result.is_error;
  const outcome = crashed
    ? "crashed"
    : result?.is_error
      ? "error"
      : (result?.subtype ?? "no_result");
  const usage = result?.usage;
  const inputTokens = usage
    ? usage.input_tokens +
      (usage.cache_read_input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0)
    : null;
  if (ok && plan.mode === "apply" && autoApply.length > 0) {
    await applyLeftoverFixes(
      baseUrl,
      adminToken,
      plan.runId,
      autoApply,
      operator
    );
  }

  const finished = await operator("finish_agent_run", {
    run_id: plan.runId,
    status: ok ? "done" : "failed",
    outcome,
    report: result?.subtype === "success" ? result.result : undefined,
    turns: result?.num_turns,
    input_tokens: inputTokens ?? undefined,
    output_tokens: usage?.output_tokens,
    cost_usd: result?.total_cost_usd,
  });
  const actions = finished.actions as Record<string, number>;
  console.log(
    `run ${plan.runId}: ${outcome}, ${result?.num_turns ?? 0} turns, ${inputTokens ?? 0} input and ${usage?.output_tokens ?? 0} output tokens, $${(result?.total_cost_usd ?? 0).toFixed(2)}`
  );
  console.log(
    `fixes: ${actions.proposed} proposed, ${actions.applied} applied, ${actions.rejected} rejected, ${actions.undone} undone`
  );
  console.log(
    `tool calls: ${[...toolCalls].map(([name, n]) => `${name}=${n}`).join(" ") || "none"}`
  );
  return ok ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(
      `claude-review: ${error instanceof Error ? error.message : "failed"}`
    );
    process.exitCode = 1;
  }
);
