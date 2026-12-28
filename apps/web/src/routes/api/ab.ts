import { createFileRoute } from "@tanstack/react-router";
import { decideAb } from "../../../worker/ab.js";
import { utcDay } from "../../../worker/reads.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";
import { classifyClient } from "../../lib/usage";

const NO_STORE = { "Cache-Control": "no-store" };

type HandlerArgs = { request: Request; context: any };

/** A counter must never show a reader an error, so failures answer 204. */
export const Route = createFileRoute("/api/ab")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) => {
        let status = 204;
        try {
          const env = await resolveWorkerEnv<Env>(context);
          if (env?.DB) {
            status = await decideAb({
              ua: request.headers.get("User-Agent"),
              fetchSite: request.headers.get("Sec-Fetch-Site"),
              client: classifyClient(request.headers).client,
              ip: request.headers.get("CF-Connecting-IP"),
              limiter: env.READ_LIMITER,
              body: await request.text(),
              db: env.DB,
              day: utcDay(Date.now()),
            });
          }
        } catch (e) {
          console.error("ab:", e);
        }
        return new Response(null, { status, headers: NO_STORE });
      },
    },
  },
});
