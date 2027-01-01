import { createFileRoute } from "@tanstack/react-router";
import { semanticSearchIds } from "../../../worker/semantic/search.js";
import { readSession } from "../../lib/db";
import { RENDER_TIME_FIELD, withEtag } from "../../lib/etag";
import { feedDaysAndBefore, getFeed } from "../../lib/feed-queries";
import { wantsReadOrder } from "../../lib/homepage-feed";
import {
  API_CONTENT_LANGUAGE,
  apiErrorResponse,
  resolveApiRequestLocale,
} from "../../lib/locale-response";
import { hasLocaleQuery, localeCacheControl } from "../../lib/locale-url";
import { getTrendingPosts } from "../../lib/trending-posts";

const FEED_CACHE_CONTROL =
  "public, max-age=60, s-maxage=21600, stale-while-revalidate=3600";

export const Route = createFileRoute("/api/feed")({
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
          return apiErrorResponse(500, {
            error: "database_unavailable",
            message: "The feed database is unavailable.",
            message_vi: "Cơ sở dữ liệu bản tin không khả dụng.",
          });
        }

        const url = new URL(request.url);
        const { days, before } = feedDaysAndBefore(url.searchParams);
        try {
          const session = readSession(db);
          const q = url.searchParams.get("q") ?? undefined;
          const semanticIds = await semanticSearchIds(
            env,
            q,
            request.headers.get("CF-Connecting-IP")
          );
          const [feed, trending_posts] = await Promise.all([
            getFeed(session, {
              category: url.searchParams.get("category") ?? undefined,
              q,
              semanticIds,
              history: url.searchParams.get("history") === "1",
              days,
              before,
              readOrder: wantsReadOrder(url.searchParams),
              summaryLengths: env?.SUMMARY_LENGTHS_ENABLED === "1",
              briefCards: hasLocaleQuery(url.search) ? lang : "both",
            }),
            getTrendingPosts(session),
          ]);
          const policy = localeCacheControl(url.search, FEED_CACHE_CONTROL);
          return withEtag(
            request,
            Response.json(
              {
                ...feed,
                trending_posts,
                features: {
                  explain: env?.EXPLAIN_ENABLED === "1",
                  summaryLengths: env?.SUMMARY_LENGTHS_ENABLED === "1",
                },
                lang,
                available_langs: ["en", "vi"],
              },
              {
                headers: {
                  "Cache-Control": policy.cacheControl,
                  "Content-Language": API_CONTENT_LANGUAGE,
                  ...(policy.vary ? { Vary: policy.vary } : {}),
                },
              }
            ),
            RENDER_TIME_FIELD
          );
        } catch (e) {
          console.error("feed:", e);
          return apiErrorResponse(500, {
            error: "query_failed",
            message: "The feed query failed.",
            message_vi: "Không thể truy vấn bản tin.",
          });
        }
      },
    },
  },
});
