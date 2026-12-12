import { createFileRoute } from "@tanstack/react-router";
import { resolveWorkerEnv, systemJson } from "../../lib/system-api";
import { loadSystemStats } from "../../lib/system-queries";

export const Route = createFileRoute("/api/system")({
  server: {
    handlers: {
      GET: async ({ context }: { context: any }) => {
        const env = await resolveWorkerEnv(context);
        const db: D1Database | undefined = env?.DB;
        if (!db) {
          return Response.json(
            { error: "D1 binding DB not configured" },
            { status: 500 }
          );
        }

        try {
          const session =
            typeof db.withSession === "function"
              ? db.withSession("first-primary")
              : db;
          const stats = await loadSystemStats(session, env);
          return systemJson(stats);
        } catch (e) {
          console.error("system:", e);
          return Response.json({ error: "query failed" }, { status: 500 });
        }
      },
    },
  },
});
