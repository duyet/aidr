import { createFileRoute } from "@tanstack/react-router";
import {
  confirmSubscription,
  isSubscribeError,
  renderConfirmPage,
  type Schedule,
  settingsChangeFromParams,
} from "../../../worker/subscribe/handlers.js";
import type { Env } from "../../../worker/types.js";
import { SITE_URL } from "../../lib/site.js";

async function resolveWaitUntil(): Promise<Schedule> {
  return (await import("cloudflare:workers")).waitUntil;
}

async function resolveEnv(context: any): Promise<Env | undefined> {
  let env: any =
    context?.cloudflare?.env || context?.env || (globalThis as any).CF_ENV;
  if (!env?.DB) {
    try {
      env = (await import("cloudflare:workers")).env;
    } catch {}
  }
  return env as Env | undefined;
}

// Response.redirect() has immutable headers; the server wrapper adds headers.
function redirect(location: string, status: 302 | 303): Response {
  return new Response(null, { status, headers: { Location: location } });
}

type HandlerArgs = { request: Request; context: any };

async function confirm(
  context: any,
  params: URLSearchParams,
  status: 302 | 303
): Promise<Response> {
  const env = await resolveEnv(context);
  if (!env?.DB) {
    return Response.json(
      { error: "D1 binding DB not configured" },
      { status: 500 }
    );
  }
  const result = await confirmSubscription(
    env,
    params.get("token"),
    settingsChangeFromParams(params),
    await resolveWaitUntil()
  );
  if (isSubscribeError(result)) {
    return redirect(`${SITE_URL}/subscribe`, status);
  }
  return redirect(
    `${SITE_URL}/subscribe?settings=${encodeURIComponent(result.token)}`,
    status
  );
}

export const Route = createFileRoute("/api/subscribe/confirm")({
  server: {
    handlers: {
      GET: async ({ request, context }: HandlerArgs) => {
        const params = new URL(request.url).searchParams;
        if (params.get("step") === "confirm") {
          return new Response(renderConfirmPage(params), {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }
        return confirm(context, params, 302);
      },
      POST: async ({ request, context }: HandlerArgs) => {
        const form = await request.formData();
        const params = new URLSearchParams();
        for (const [name, value] of form.entries()) {
          if (typeof value === "string") params.append(name, value);
        }
        return confirm(context, params, 303);
      },
    },
  },
});
