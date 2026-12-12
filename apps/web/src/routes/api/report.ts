import { createFileRoute } from "@tanstack/react-router";
import { decideReaderReport } from "../../../worker/reader-reports.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };

type HandlerArgs = { request: Request; context: any };

/** Any reader report (`worker/reader-reports.ts`) from the iPhone app or the
 *  website itself. No CORS handler: the app's custom header forces a preflight
 *  no browser passes, and the website posts same-origin. */
export const Route = createFileRoute("/api/report")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) => {
        try {
          const env = await resolveWorkerEnv<Env>(context);
          if (!env?.DB) {
            return new Response(null, { status: 503, headers: NO_STORE });
          }
          const body = await request.text();
          const status = await decideReaderReport({
            headers: request.headers,
            ip: request.headers.get("CF-Connecting-IP"),
            body,
            db: env.DB,
            now: Date.now(),
          });
          if (status === 204) {
            return new Response(null, { status, headers: NO_STORE });
          }
          const error = {
            400: "invalid_report",
            403: "forbidden",
            404: "not_found",
            413: "too_large",
            429: "rate_limited",
          }[status];
          return Response.json({ error }, { status, headers: NO_STORE });
        } catch (e) {
          console.error("report:", e);
          return new Response(null, { status: 503, headers: NO_STORE });
        }
      },
    },
  },
});
