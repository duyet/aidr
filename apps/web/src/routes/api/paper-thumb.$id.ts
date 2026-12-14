import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { servePaperThumb } from "../../lib/paper-thumb-serve";

type HandlerArgs = {
  request: Request;
  params: { id: string };
  context: any;
};

export const Route = createFileRoute("/api/paper-thumb/$id")({
  server: {
    handlers: {
      GET: async ({ request, params, context }: HandlerArgs) => {
        let env =
          context?.cloudflare?.env ||
          context?.env ||
          (globalThis as any).CF_ENV;
        if (!env?.DB) {
          try {
            env = (await import("cloudflare:workers")).env;
          } catch {}
        }
        const ctx = context?.cloudflare?.ctx ?? context?.ctx;
        const db: D1Database | undefined = env?.DB;
        if (!db)
          return Response.json(
            { error: "D1 binding DB not configured" },
            { status: 500 }
          );
        return servePaperThumb(
          {
            db: readSession(db),
            bucket: env?.OG_CACHE,
            images: env?.IMAGES,
            cache: (globalThis as { caches?: { default?: Cache } }).caches
              ?.default,
            background: async (work) => {
              const safe = work.catch(() => undefined);
              if (ctx?.waitUntil) ctx.waitUntil(safe);
              else await safe;
            },
            origin: new URL(request.url).origin,
          },
          params.id
        );
      },
    },
  },
});
