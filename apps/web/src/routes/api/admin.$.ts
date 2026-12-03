import { createFileRoute } from "@tanstack/react-router";
import { adminActor, checkAdminAuth } from "../../../worker/admin/auth.js";
import { matchAdminRoute } from "../../../worker/admin/routes.js";
import type { Env } from "../../../worker/types.js";

async function resolveEnv(context: any): Promise<Env | undefined> {
  let env: any =
    context?.cloudflare?.env || context?.env || (globalThis as any).CF_ENV;
  if (!env?.DB) {
    try {
      env = (await import("cloudflare:workers")).env;
    } catch {
      // not running in a workers runtime
    }
  }
  return env as Env | undefined;
}

async function handle(
  method: string,
  splat: string,
  request: Request,
  context: any
): Promise<Response> {
  const env = await resolveEnv(context);
  if (!env?.DB) {
    return Response.json(
      { error: "D1 binding DB not configured" },
      { status: 500 }
    );
  }

  const match = matchAdminRoute(method, splat.split("/").filter(Boolean));
  let actor: string | null = null;
  if (!match?.route.public) {
    const authResponse = await checkAdminAuth(request, env);
    if (authResponse) return authResponse;
    actor = await adminActor(request, env);
  }
  if (!match) return Response.json({ error: "not found" }, { status: 404 });
  return match.route.handle({
    env,
    request,
    url: new URL(request.url),
    params: match.params,
    actor,
  });
}

type HandlerArgs = { request: Request; params: any; context: any };

// Bearer-token-gated admin API — never cached at the edge or by browsers.
function noStore(res: Response): Response {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const Route = createFileRoute("/api/admin/$")({
  server: {
    handlers: {
      GET: async ({ request, params, context }: HandlerArgs) =>
        noStore(await handle("GET", params?._splat ?? "", request, context)),
      POST: async ({ request, params, context }: HandlerArgs) =>
        noStore(await handle("POST", params?._splat ?? "", request, context)),
      PUT: async ({ request, params, context }: HandlerArgs) =>
        noStore(await handle("PUT", params?._splat ?? "", request, context)),
      DELETE: async ({ request, params, context }: HandlerArgs) =>
        noStore(await handle("DELETE", params?._splat ?? "", request, context)),
    },
  },
});
