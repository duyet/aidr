import { createFileRoute } from "@tanstack/react-router";
import { getLeaderboard } from "../../lib/model-benchmarks";
import { badBenchmark, benchmarksApi } from "../../lib/models-api";

/** `GET /api/models/leaderboard?benchmark=<id>[&source=epoch|aa|card][&limit=25]`. */
export const Route = createFileRoute("/api/models/leaderboard")({
  server: {
    handlers: {
      GET: ({ request, context }: { request: Request; context: any }) =>
        benchmarksApi(request, context, async (db, params) => {
          const limit = Number.parseInt(params.get("limit") ?? "", 10);
          const board = await getLeaderboard(db, {
            benchmark: params.get("benchmark") ?? "",
            source: params.get("source"),
            limit: Number.isFinite(limit) ? limit : undefined,
          });
          return board ?? badBenchmark();
        }),
    },
  },
});
