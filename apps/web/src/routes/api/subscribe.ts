import { createFileRoute } from "@tanstack/react-router";
import { readTextCapped } from "../../../worker/request-body.js";
import { preflight, withCors } from "../../../worker/subscribe/cors.js";
import {
  getPrefsByToken,
  isSubscribeError,
  parseSubscribeBody,
  type Schedule,
  subscribe,
  unsubscribe,
  updatePrefsByToken,
} from "../../../worker/subscribe/handlers.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const MAX_BODY_BYTES = 16 * 1024;

async function resolveWaitUntil(): Promise<Schedule> {
  return (await import("cloudflare:workers")).waitUntil;
}

function clientIp(request: Request): string | null {
  const cf = (request as Request & { cf?: unknown }).cf;
  return cf ? request.headers.get("CF-Connecting-IP") : null;
}

function isOneClickBody(request: Request, raw: string): boolean {
  const type = request.headers.get("Content-Type") ?? "";
  return (
    raw.trim() === "List-Unsubscribe=One-Click" ||
    type.includes("application/x-www-form-urlencoded")
  );
}

type HandlerArgs = { request: Request; context: any };

export const Route = createFileRoute("/api/subscribe")({
  server: {
    handlers: {
      OPTIONS: async ({ request }: HandlerArgs) => preflight(request),
      GET: async ({ request, context }: HandlerArgs) => {
        const env = await resolveWorkerEnv<Env>(context);
        if (!env?.DB) {
          return withCors(
            request,
            Response.json(
              { error: "D1 binding DB not configured" },
              { status: 500 }
            )
          );
        }
        const token = new URL(request.url).searchParams.get("token");
        const result = await getPrefsByToken(env, token);
        if (isSubscribeError(result)) {
          return withCors(
            request,
            Response.json({ error: result.error }, { status: result.status })
          );
        }
        return withCors(request, Response.json(result));
      },
      PATCH: async ({ request, context }: HandlerArgs) => {
        const env = await resolveWorkerEnv<Env>(context);
        if (!env?.DB) {
          return withCors(
            request,
            Response.json(
              { error: "D1 binding DB not configured" },
              { status: 500 }
            )
          );
        }
        const token = new URL(request.url).searchParams.get("token");
        let body: Record<string, unknown> = {};
        let raw: string | null;
        try {
          raw = await readTextCapped(request, MAX_BODY_BYTES);
        } catch {
          return withCors(
            request,
            Response.json({ error: "invalid JSON body" }, { status: 400 })
          );
        }
        if (raw === null) {
          return withCors(
            request,
            Response.json({ error: "payload too large" }, { status: 413 })
          );
        }
        try {
          body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        } catch {
          return withCors(
            request,
            Response.json({ error: "invalid JSON body" }, { status: 400 })
          );
        }
        const result = await updatePrefsByToken(env, token, body);
        if (isSubscribeError(result)) {
          return withCors(
            request,
            Response.json({ error: result.error }, { status: result.status })
          );
        }
        return withCors(request, Response.json(result));
      },
      POST: async ({ request, context }: HandlerArgs) => {
        const env = await resolveWorkerEnv<Env>(context);
        if (!env?.DB) {
          return withCors(
            request,
            Response.json(
              { error: "D1 binding DB not configured" },
              { status: 500 }
            )
          );
        }
        const url = new URL(request.url);
        const token = url.searchParams.get("token");
        const raw = await readTextCapped(request, MAX_BODY_BYTES);
        if (raw === null) {
          return withCors(
            request,
            Response.json({ error: "payload too large" }, { status: 413 })
          );
        }
        if (token && (raw.length === 0 || isOneClickBody(request, raw))) {
          const result = await unsubscribe(env, token);
          if (isSubscribeError(result)) {
            return withCors(
              request,
              Response.json({ error: result.error }, { status: result.status })
            );
          }
          return withCors(request, Response.json(result));
        }
        let body: any;
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          return withCors(
            request,
            Response.json({ error: "invalid JSON body" }, { status: 400 })
          );
        }
        const input = parseSubscribeBody(body);
        const result = isSubscribeError(input)
          ? input
          : await subscribe(env, input, {
              ip: clientIp(request),
              schedule: await resolveWaitUntil(),
            });
        if (isSubscribeError(result)) {
          return withCors(
            request,
            Response.json({ error: result.error }, { status: result.status })
          );
        }
        return withCors(request, Response.json(result));
      },
      DELETE: async ({ request, context }: HandlerArgs) => {
        const env = await resolveWorkerEnv<Env>(context);
        if (!env?.DB) {
          return withCors(
            request,
            Response.json(
              { error: "D1 binding DB not configured" },
              { status: 500 }
            )
          );
        }
        const url = new URL(request.url);
        const token = url.searchParams.get("token");
        const result = await unsubscribe(env, token);
        if (isSubscribeError(result)) {
          return withCors(
            request,
            Response.json({ error: result.error }, { status: result.status })
          );
        }
        return withCors(request, Response.json(result));
      },
    },
  },
});
