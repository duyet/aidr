import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { withEtag } from "../../lib/etag";
import { feedDaysAndBefore } from "../../lib/feed-queries";
import {
  API_CONTENT_LANGUAGE,
  apiErrorResponse,
  resolveApiRequestLocale,
} from "../../lib/locale-response";
import { localeCacheControl } from "../../lib/locale-url";
import {
  getModelReleases,
  parseModelReleaseCriteria,
  parseModelReleaseFilter,
} from "../../lib/model-releases";

const MODELS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

export const Route = createFileRoute("/api/models")({
  server: {
    handlers: {
      GET: async ({ request, context }: { request: Request; context: any }) => {
        const locale = resolveApiRequestLocale(request);
        if (!locale.ok) return locale.response;
        const lang = locale.locale.lang;

        let env =
          context?.cloudflare?.env ||
          context?.env ||
          (globalThis as any).CF_ENV;
        if (!env?.DB) {
          try {
            env = (await import("cloudflare:workers")).env;
          } catch {}
        }
        const db: D1Database | undefined = env?.DB;
        if (!db) {
          return apiErrorResponse(503, {
            error: "database_unavailable",
            message: "The model releases database is unavailable.",
            message_vi: "Cơ sở dữ liệu model mới không khả dụng.",
          });
        }

        const url = new URL(request.url);
        const { days, before } = feedDaysAndBefore(url.searchParams);
        const limit = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
        try {
          const body = await getModelReleases(readSession(db), {
            lang,
            days,
            before,
            filter: parseModelReleaseFilter(url.searchParams.get("filter")),
            criteria: parseModelReleaseCriteria(url.searchParams),
            limit: Number.isFinite(limit) ? limit : undefined,
          });
          const policy = localeCacheControl(url.search, MODELS_CACHE_CONTROL);
          return withEtag(
            request,
            Response.json(
              { ...body, available_langs: ["en", "vi"] },
              {
                headers: {
                  "Cache-Control": policy.cacheControl,
                  "Content-Language": API_CONTENT_LANGUAGE,
                  ...(policy.vary ? { Vary: policy.vary } : {}),
                },
              }
            )
          );
        } catch (e) {
          console.error("models:", e);
          return apiErrorResponse(500, {
            error: "query_failed",
            message: "The model releases query failed.",
            message_vi: "Không thể truy vấn danh sách model mới.",
          });
        }
      },
    },
  },
});
