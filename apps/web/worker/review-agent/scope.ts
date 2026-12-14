/**
 * The review agent's MCP session (ALGORITHM.md "Review agent"). The GitHub
 * Actions script sends the admin bearer plus `X-Aidr-Agent-Run: <run id>`;
 * the model never sees either. With that header the server lists and runs
 * only the read tools and AGENT_ADMIN_TOOLS (tools.ts), writes into that run only, strips
 * reader notes, and decides reader reports only in an apply run.
 */
import type { HandlerError } from "../admin/handlers/common.js";
import { adminToolCall } from "../admin/routes.js";
import type { AdminMcpToolName } from "../mcp/admin-tools.js";
import type { Env } from "../types.js";
import { agentRunMode } from "./actions.js";
import { isAgentAdminTool } from "./tools.js";

export async function agentToolCall(
  env: Env,
  name: AdminMcpToolName,
  args: Record<string, unknown>,
  runId: string
): Promise<unknown> {
  if (!isAgentAdminTool(name)) {
    return {
      error: `${name} is not available to the review agent`,
      status: 403,
    } satisfies HandlerError;
  }
  const actor = `agent:${runId}`;
  if (
    name === "decide_reader_reports" &&
    (await agentRunMode(env, runId)) !== "apply"
  ) {
    return {
      error: "reader reports are decided only in an apply run",
      status: 403,
    } satisfies HandlerError;
  }
  const result = await adminToolCall(name)(
    env,
    { ...args, run_id: runId },
    actor
  );
  if (name !== "list_reader_reports") return result;
  const { reports, ...rest } = result as { reports: Record<string, unknown>[] };
  return {
    ...rest,
    reports: reports.map(({ notes: _notes, ...report }) => report),
  };
}
