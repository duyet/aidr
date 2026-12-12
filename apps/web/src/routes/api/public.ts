import { createFileRoute } from "@tanstack/react-router";
import { RENDER_TIME_FIELD, withEtag } from "../../lib/etag";
import {
  API_CONTENT_LANGUAGE,
  resolveApiRequestLocale,
} from "../../lib/locale-response";
import { localeCacheControl } from "../../lib/locale-url";
import { PUBLIC_CACHE_CONTROL, servePublicApi } from "../../lib/public-api";

type HandlerArgs = { request: Request; context: any };

export const Route = createFileRoute("/api/public")({
  server: {
    handlers: {
      GET: async ({ request, context }: HandlerArgs) => {
        const locale = resolveApiRequestLocale(request);
        if (!locale.ok) return locale.response;
        const lang = locale.locale.lang;

        let env =
          context?.cloudflare?.env ||
          context?.env ||
          (globalThis as any).CF_ENV;
        if (!env?.DB) {
          try {
            env = (await import("cloudflare:workers")).env;
          } catch {}
        }
        const url = new URL(request.url);
        const response = await servePublicApi(env?.DB, lang);
        const policy = localeCacheControl(url.search, PUBLIC_CACHE_CONTROL);
        const headers = new Headers(response.headers);
        if (response.status === 200) {
          headers.set("Cache-Control", policy.cacheControl);
          if (policy.vary) headers.set("Vary", policy.vary);
        }
        headers.set("Content-Language", API_CONTENT_LANGUAGE);
        return withEtag(
          request,
          new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          }),
          RENDER_TIME_FIELD
        );
      },
    },
  },
});
