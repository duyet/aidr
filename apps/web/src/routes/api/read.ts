import { createFileRoute } from "@tanstack/react-router";
import { decidePageView, isPageViewRequest } from "../../../worker/pageview.js";
import { decideRead, utcDay } from "../../../worker/reads.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };

function noContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE });
}

type HandlerArgs = { request: Request; context: any };

export const Route = createFileRoute("/api/read")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) => {
        try {
          const env = await resolveWorkerEnv<Env>(context);
          if (!env?.DB) return noContent();
          const body = await request.text();
          const cf = (request as Request & { cf?: unknown }).cf;
          if (isPageViewRequest(body)) {
            const pageStatus = await decidePageView({
              ua: request.headers.get("User-Agent"),
              fetchSite: request.headers.get("Sec-Fetch-Site"),
              cf,
              ip: request.headers.get("CF-Connecting-IP"),
              limiter: env.READ_LIMITER,
              body,
              db: env.DB,
              day: utcDay(Date.now()),
            });
            if (pageStatus === 204) return noContent();
            return Response.json(
              { error: "invalid_page" },
              { status: pageStatus, headers: NO_STORE }
            );
          }
          const status = await decideRead({
            ua: request.headers.get("User-Agent"),
            fetchSite: request.headers.get("Sec-Fetch-Site"),
            origin: request.headers.get("Origin"),
            cf,
            ip: request.headers.get("CF-Connecting-IP"),
            limiter: env.READ_LIMITER,
            body,
            db: env.DB,
            day: utcDay(Date.now()),
          });
          if (status === 204) return noContent();
          return Response.json(
            { error: status === 404 ? "not_found" : "invalid_read" },
            { status, headers: NO_STORE }
          );
        } catch (e) {
          console.error("read:", e);
          return noContent();
        }
      },
    },
  },
});
