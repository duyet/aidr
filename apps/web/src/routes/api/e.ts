import { createFileRoute } from "@tanstack/react-router";
import { decideIosEvents } from "../../../worker/ios-events.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };

type HandlerArgs = { request: Request; context: any };

/** The iPhone app's analytics batch (`worker/ios-events.ts`). A reader never
 *  sees a failure: only a malformed or oversize batch is refused. No CORS
 *  handler: the app's custom header forces a preflight no browser passes. */
export const Route = createFileRoute("/api/e")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) => {
        try {
          const env = await resolveWorkerEnv<Env>(context);
          const { status, forward } = await decideIosEvents({
            headers: request.headers,
            body: await request.text(),
            ip: request.headers.get("CF-Connecting-IP"),
            limiter: env?.EVENTS_LIMITER,
            token: env?.POSTHOG_PROJECT_TOKEN,
            host: env?.POSTHOG_HOST,
            now: new Date(),
          });
          if (forward) {
            (await import("cloudflare:workers")).waitUntil(forward);
          }
          return new Response(null, { status, headers: NO_STORE });
        } catch (e) {
          console.error("ios-events:", e);
          return new Response(null, { status: 204, headers: NO_STORE });
        }
      },
    },
  },
});
