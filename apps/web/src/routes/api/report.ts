import { createFileRoute } from "@tanstack/react-router";
import {
  decideExplainReport,
  isExplainReportBody,
} from "../../../worker/explain-reports.js";
import { decideMediaReport } from "../../../worker/media-reports.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };

type HandlerArgs = { request: Request; context: any };

/** A bad story picture or video (`worker/media-reports.ts`) or a wrong
 *  Explain answer (`kind: "explain"`, `worker/explain-reports.ts`), reported
 *  from the iPhone app. No CORS handler: the app's custom header forces a
 *  preflight no browser passes. */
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
          const decide = isExplainReportBody(body)
            ? decideExplainReport
            : decideMediaReport;
          const status = await decide({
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
