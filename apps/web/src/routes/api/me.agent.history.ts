import { createFileRoute } from "@tanstack/react-router";
import { agentDelete, agentHistory } from "../../../worker/story-agent/http.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

type HandlerArgs = { request: Request; context: any };

export const Route = createFileRoute("/api/me/agent/history")({
  server: {
    handlers: {
      GET: async ({ request, context }: HandlerArgs) =>
        agentHistory(request, await resolveWorkerEnv<Env>(context)),
      DELETE: async ({ request, context }: HandlerArgs) =>
        agentDelete(request, await resolveWorkerEnv<Env>(context)),
    },
  },
});
