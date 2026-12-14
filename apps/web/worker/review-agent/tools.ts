/**
 * The review agent's MCP surface, shared by the Worker (worker/review-agent/scope.ts)
 * and the GitHub Actions script (scripts/claude-review.ts). No Worker imports.
 */
import { PUBLIC_READ_TOOLS } from "../../src/lib/public-read-tools.js";
import type { AdminMcpToolName } from "../mcp/admin-tools.js";

/** Sent by the script with the admin bearer; the model never sees it. */
export const AGENT_RUN_HEADER = "x-aidr-agent-run";

export const AGENT_ADMIN_TOOLS = [
  "preview_ranking",
  "list_reader_reports",
  "decide_reader_reports",
  "propose_fix",
  "apply_fix",
] as const satisfies readonly AdminMcpToolName[];

/** Every MCP tool the agent may call. */
export const AGENT_TOOL_NAMES: readonly string[] = [
  ...PUBLIC_READ_TOOLS.map((tool) => tool.name),
  ...AGENT_ADMIN_TOOLS,
];

export function isAgentAdminTool(
  name: string
): name is (typeof AGENT_ADMIN_TOOLS)[number] {
  return (AGENT_ADMIN_TOOLS as readonly string[]).includes(name);
}
