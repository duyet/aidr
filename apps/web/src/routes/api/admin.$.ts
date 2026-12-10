import { createFileRoute } from "@tanstack/react-router";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";

async function handle(
  method: string,
  splat: string,
  request: Request,
  context: any
): Promise<Response> {
  const env = await resolveWorkerEnv<Env>(context);
  if (!env?.DB) {
    return Response.json(
      { error: "D1 binding DB not configured" },
      { status: 500 }
    );
  }

  // Imported here, not at the top: every page render evaluates this file, and
  // the admin handlers are the largest part of what it used to pull in.
  const [{ adminActor, checkAdminAuth }, { matchAdminRoute }] =
    await Promise.all([
      import("../../../worker/admin/auth.js"),
      import("../../../worker/admin/routes.js"),
    ]);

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
