import { createFileRoute } from "@tanstack/react-router";
import { getPareto } from "../../lib/model-benchmarks";
import { badBenchmark, benchmarksApi } from "../../lib/models-api";

/** `GET /api/models/pareto?benchmark=<id>[&source=...][&x=cost_per_task|price_per_m]`. */
export const Route = createFileRoute("/api/models/pareto")({
  server: {
    handlers: {
      GET: ({ request, context }: { request: Request; context: any }) =>
        benchmarksApi(request, context, async (db, params) => {
          const chart = await getPareto(db, {
            benchmark: params.get("benchmark") ?? "",
            source: params.get("source"),
            x: params.get("x"),
          });
          return chart ?? badBenchmark();
        }),
    },
  },
});
