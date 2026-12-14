/**
 * The review agent's MCP session (ALGORITHM.md "Review agent"). The GitHub
 * Actions script sends the admin bearer plus `X-Aidr-Agent-Run: <run id>`;
 * the model never sees either. With that header the server lists and runs
 * only the read tools and the tools below, writes into that run only, strips
 * reader notes, and decides reader reports only in an apply run.
 */
import { PUBLIC_READ_TOOLS } from "../../src/lib/public-read-tools.js";
import type { HandlerError } from "../admin/handlers/common.js";
import { adminToolCall } from "../admin/routes.js";
import type { AdminMcpToolName } from "../mcp/admin-tools.js";
import type { Env } from "../types.js";
import { agentRunMode } from "./actions.js";

export const AGENT_RUN_HEADER = "x-aidr-agent-run";

export const AGENT_ADMIN_TOOLS = [
  "preview_ranking",
  "list_reader_reports",
  "decide_reader_reports",
  "propose_fix",
  "apply_fix",
] as const satisfies readonly AdminMcpToolName[];

/** Every MCP tool the agent may call, for the script's allow list. */
export const AGENT_TOOL_NAMES: readonly string[] = [
  ...PUBLIC_READ_TOOLS.map((tool) => tool.name),
  ...AGENT_ADMIN_TOOLS,
];

export function isAgentAdminTool(
  name: string
): name is (typeof AGENT_ADMIN_TOOLS)[number] {
  return (AGENT_ADMIN_TOOLS as readonly string[]).includes(name);
}

export async function agentToolCall(
  env: Env,
  name: AdminMcpToolName,
  args: Record<string, unknown>,
  runId: string
): Promise<unknown> {
  if (!isAgentAdminTool(name)) {
    return { error: `${name} is not available to the review agent`, status: 403 } satisfies HandlerError;
  }
  const actor = `agent:${runId}`;
  if (name === "decide_reader_reports" && (await agentRunMode(env, runId)) !== "apply") {
    return { error: "reader reports are decided only in an apply run", status: 403 } satisfies HandlerError;
  }
  const result = await adminToolCall(name)(env, { ...args, run_id: runId }, actor);
  if (name !== "list_reader_reports") return result;
  const { reports, ...rest } = result as { reports: Record<string, unknown>[] };
  return {
    ...rest,
    reports: reports.map(({ notes: _notes, ...report }) => report),
  };
}
