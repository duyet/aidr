import { createFileRoute } from "@tanstack/react-router";
import { pushReady } from "../../../worker/push/apns.js";
import {
  deleteDevice,
  parseInstallId,
  parseRegistration,
  upsertDevice,
} from "../../../worker/push/devices.js";
import { readTextCapped } from "../../../worker/request-body.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BODY_CHARS = 2048;

type HandlerArgs = { request: Request; context: any };

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

async function open(
  request: Request,
  context: unknown
): Promise<{ env: Env; body: unknown } | Response> {
  const env = await resolveWorkerEnv<Env>(context);
  if (!env?.DB) return fail(503, "unavailable");
  const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (env.PUSH_LIMITER && !(await env.PUSH_LIMITER.limit({ key })).success) {
    return fail(429, "rate_limited");
  }
  const text = await readTextCapped(request, MAX_BODY_CHARS * 4);
  if (text === null || text.length > MAX_BODY_CHARS) {
    return fail(400, "invalid_body");
  }
  try {
    return { env, body: JSON.parse(text) };
  } catch {
    return fail(400, "invalid_body");
  }
}

export const Route = createFileRoute("/api/push/devices")({
  server: {
    handlers: {
      PUT: async ({ request, context }: HandlerArgs) => {
        try {
          const opened = await open(request, context);
          if (opened instanceof Response) return opened;
          const { env, body } = opened;
          const registration = parseRegistration(body);
          if ("error" in registration) return fail(400, registration.error);
          await upsertDevice(env.DB, registration, Date.now());
          const sending = pushReady(env)
            ? registration.kinds.filter(
                (kind) => kind === "trending" || kind === "paper"
              )
            : [];
          return Response.json({ sending }, { headers: NO_STORE });
        } catch (error) {
          console.error("push register:", error);
          return fail(500, "failed");
        }
      },
      DELETE: async ({ request, context }: HandlerArgs) => {
        try {
          const opened = await open(request, context);
          if (opened instanceof Response) return opened;
          const installId = parseInstallId(opened.body);
          if (!installId) return fail(400, "invalid_install_id");
          await deleteDevice(opened.env.DB, installId);
          return new Response(null, { status: 204, headers: NO_STORE });
        } catch (error) {
          console.error("push unregister:", error);
          return fail(500, "failed");
        }
      },
    },
  },
});
