import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { RENDER_TIME_FIELD, withEtag } from "../../lib/etag";
import { feedDaysAndBefore, getFeed } from "../../lib/feed-queries";
import { wantsReadOrder } from "../../lib/homepage-feed";
import {
  API_CONTENT_LANGUAGE,
  apiErrorResponse,
  resolveApiRequestLocale,
} from "../../lib/locale-response";
import { localeCacheControl } from "../../lib/locale-url";
import { getTrendingPosts } from "../../lib/trending-posts";

const FEED_CACHE_CONTROL =
  "public, max-age=60, s-maxage=120, stale-while-revalidate=300";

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
        // Window validation lives with the query so /api/feed and the RSS
        // document at /feed.xml cannot drift apart.
        const { days, before } = feedDaysAndBefore(url.searchParams);
        try {
          const session = readSession(db);
          const [feed, trending_posts] = await Promise.all([
            getFeed(session, {
              category: url.searchParams.get("category") ?? undefined,
              q: url.searchParams.get("q") ?? undefined,
              days,
              before,
              readOrder: wantsReadOrder(url.searchParams),
              summaryLengths: env?.SUMMARY_LENGTHS_ENABLED === "1",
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
                // The app's kill switches for Explain and the summary lengths;
                // off unless set to "1".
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
