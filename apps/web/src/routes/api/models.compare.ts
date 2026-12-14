import { createFileRoute } from "@tanstack/react-router";
import { apiErrorResponse } from "../../lib/locale-response";
import {
  getModelComparison,
  parseCompareIds,
} from "../../lib/model-benchmarks";
import { benchmarksApi } from "../../lib/models-api";

/** `GET /api/models/compare?ids=<key>,<key>[,...]`: up to four model keys. */
export const Route = createFileRoute("/api/models/compare")({
  server: {
    handlers: {
      GET: ({ request, context }: { request: Request; context: any }) =>
        benchmarksApi(request, context, async (db, params) => {
          const keys = parseCompareIds(params.get("ids"));
          if (keys.length < 2)
            return apiErrorResponse(400, {
              error: "ids_required",
              message: "ids needs two to four comma separated model keys.",
              message_vi:
                "ids cần từ hai đến bốn khóa model, cách nhau bằng dấu phẩy.",
            });
          return getModelComparison(db, keys);
        }),
    },
  },
});
