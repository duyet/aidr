import { createFileRoute } from "@tanstack/react-router";
import type { ClerkWebhookEnv } from "../../../worker/clerk-webhook.js";
import { handleClerkWebhook } from "../../../worker/clerk-webhook.js";
import { resolveWorkerEnv } from "../../lib/system-api";

type HandlerArgs = { request: Request; context: any };

export const Route = createFileRoute("/api/webhooks/clerk")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) =>
        handleClerkWebhook(
          request,
          (await resolveWorkerEnv<ClerkWebhookEnv>(context)) ??
            ({} as ClerkWebhookEnv)
        ),
    },
  },
});
