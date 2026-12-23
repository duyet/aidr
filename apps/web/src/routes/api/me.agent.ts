import { createFileRoute } from "@tanstack/react-router";
import { agentAsk, agentStatus } from "../../../worker/story-agent/http.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

type HandlerArgs = { request: Request; context: any };

export const Route = createFileRoute("/api/me/agent")({
  server: {
    handlers: {
      GET: async ({ request, context }: HandlerArgs) =>
        agentStatus(request, await resolveWorkerEnv<Env>(context)),
      POST: async ({ request, context }: HandlerArgs) =>
        agentAsk(request, await resolveWorkerEnv<Env>(context)),
    },
  },
});
