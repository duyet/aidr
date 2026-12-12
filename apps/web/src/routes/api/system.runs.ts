import { createFileRoute } from "@tanstack/react-router";
import { systemHandler } from "../../lib/system-api";
import { loadSystemRuns } from "../../lib/system-queries";

export const Route = createFileRoute("/api/system/runs")({
  server: {
    handlers: {
      GET: async ({ context }: { context: any }) =>
        systemHandler(context, "runs", async (db) => ({
          runs: await loadSystemRuns(db),
        })),
    },
  },
});
