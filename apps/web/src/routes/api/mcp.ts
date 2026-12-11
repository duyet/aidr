import { createFileRoute } from "@tanstack/react-router";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

export const Route = createFileRoute("/api/mcp")({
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
        if (!env?.DB) {
          return Response.json(
            { error: "D1 binding DB not configured" },
            { status: 500 }
          );
        }
        // Imported here: every page render evaluates this file.
        const { handleMcpRequest } = await import(
          "../../../worker/admin/mcp.js"
        );
        return handleMcpRequest(request, env);
      },
      GET: async () =>
        Response.json({ error: "method not allowed" }, { status: 405 }),
    },
  },
});
