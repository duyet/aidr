import { createFileRoute } from "@tanstack/react-router";
import {
  decideReaderReport,
  MAX_REPORT_BODY_BYTES,
  reportGate,
} from "../../../worker/reader-reports.js";
import { readTextCapped } from "../../../worker/request-body.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };

type HandlerArgs = { request: Request; context: any };

function statusResponse(status: number): Response {
  if (status === 204) return new Response(null, { status, headers: NO_STORE });
  const error = {
    400: "invalid_report",
    403: "forbidden",
    404: "not_found",
    413: "too_large",
    429: "rate_limited",
  }[status as 400 | 403 | 404 | 413 | 429];
  return Response.json({ error }, { status, headers: NO_STORE });
}

export const Route = createFileRoute("/api/report")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) => {
        try {
          const env = await resolveWorkerEnv<Env>(context);
          if (!env?.DB) {
            return new Response(null, { status: 503, headers: NO_STORE });
          }
          const ip = request.headers.get("CF-Connecting-IP");
          const gate = reportGate(request.headers, ip);
          if ("status" in gate) return statusResponse(gate.status);
          const body = await readTextCapped(request, MAX_REPORT_BODY_BYTES);
          if (body === null) return statusResponse(413);
          const status = await decideReaderReport({
            headers: request.headers,
            ip,
            body,
            db: env.DB,
            now: Date.now(),
          });
          return statusResponse(status);
        } catch (e) {
          console.error("report:", e);
          return new Response(null, { status: 503, headers: NO_STORE });
        }
      },
    },
  },
});
