import { createFileRoute } from "@tanstack/react-router";
import type { Env } from "../../../worker/types.js";
import { handleYoutubeBrokerRequest } from "../../../worker/youtube-token.js";
import { resolveWorkerEnv } from "../../lib/system-api";

export const Route = createFileRoute("/api/internal/youtube-token")({
  server: {
    handlers: {
      POST: async ({
        request,
        context,
      }: {
        request: Request;
        context: any;
      }) => {
        const env = await resolveWorkerEnv<Env>(context);
        if (!env) return Response.json({ error: "not found" }, { status: 404 });
        return handleYoutubeBrokerRequest(request, env);
      },
      GET: async () =>
        Response.json({ error: "method not allowed" }, { status: 405 }),
    },
  },
});
