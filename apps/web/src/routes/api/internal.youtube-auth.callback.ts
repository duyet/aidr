import { createFileRoute } from "@tanstack/react-router";
import type { Env } from "../../../worker/types.js";
import { handleYoutubeAuthCallback } from "../../../worker/youtube-auth.js";
import { resolveWorkerEnv } from "../../lib/system-api";

export const Route = createFileRoute("/api/internal/youtube-auth/callback")({
  server: {
    handlers: {
      GET: async ({ request, context }: { request: Request; context: any }) => {
        const env = await resolveWorkerEnv<Env>(context);
        if (!env) return new Response("Not found", { status: 404 });
        return handleYoutubeAuthCallback(request, env);
      },
    },
  },
});
