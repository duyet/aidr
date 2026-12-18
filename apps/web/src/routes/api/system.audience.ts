import { createFileRoute } from "@tanstack/react-router";
import { loadAudienceStats } from "../../lib/audience-queries";
import {
  AUDIENCE_CACHE_CONTROL,
  resolveWorkerEnv,
  systemDb,
  systemJson,
} from "../../lib/system-api";
import { loadUsageHistory } from "../../lib/usage-history";

export const Route = createFileRoute("/api/system/audience")({
  server: {
    handlers: {
      GET: async ({ context }: { context: any }) => {
        const db = await systemDb(context);
        if (!db) {
          return Response.json(
            { error: "D1 binding DB not configured" },
            { status: 500 },
          );
        }
        try {
          const [stats, usage] = await Promise.all([
            loadAudienceStats(db),
            loadUsageHistory(await resolveWorkerEnv(context)),
          ]);
          return systemJson({ ...stats, usage }, AUDIENCE_CACHE_CONTROL);
        } catch (error) {
          console.error("system/audience:", error);
          return Response.json({ error: "query failed" }, { status: 500 });
        }
      },
    },
  },
});
