import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { withEtag } from "../../lib/etag";
import { langFromQuery } from "../../lib/lang";
import { apiErrorResponse } from "../../lib/locale-response";
import { resolveWorkerEnv } from "../../lib/system-api";
import { loadTags, parseTagDays } from "../../lib/tag-queries";

const TAGS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

/**
 * `GET /api/tags[?days=7][&lang=en|vi]`: published-story counts per facet
 * value over the last `days` (1 to 30), and the entity and kind values
 * rising fastest (last 24h against the 7 days before). Labels are in
 * `lang` only.
 */
export const Route = createFileRoute("/api/tags")({
  server: {
    handlers: {
      GET: async ({ request, context }: { request: Request; context: any }) => {
        const env = await resolveWorkerEnv<{ DB?: D1Database }>(context);
        if (!env?.DB)
          return apiErrorResponse(503, {
            error: "database_unavailable",
            message: "The tags database is unavailable.",
            message_vi: "Cơ sở dữ liệu thẻ không khả dụng.",
          });
        const params = new URL(request.url).searchParams;
        try {
          const body = await loadTags(readSession(env.DB), {
            days: parseTagDays(params.get("days")),
            lang: langFromQuery(params) ?? "en",
            nowSec: Math.floor(Date.now() / 1000),
          });
          return withEtag(
            request,
            Response.json(body, {
              headers: { "Cache-Control": TAGS_CACHE_CONTROL },
            })
          );
        } catch (e) {
          console.error("tags:", e);
          return apiErrorResponse(500, {
            error: "query_failed",
            message: "The tags query failed.",
            message_vi: "Không thể truy vấn thẻ.",
          });
        }
      },
    },
  },
});
