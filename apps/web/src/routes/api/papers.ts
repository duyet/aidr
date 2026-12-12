import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { withEtag } from "../../lib/etag";
import { PAPERS_CACHE_CONTROL, paperJson } from "../../lib/paper-api";
import {
  listPapers,
  loadPaperCatalog,
  PAPERS_LIST_DEFAULT,
} from "../../lib/paper-queries";

type HandlerArgs = { request: Request };

export const Route = createFileRoute("/api/papers")({
  server: {
    handlers: {
      GET: async ({ request }: HandlerArgs) => {
        let db: D1Database | undefined;
        try {
          db = ((await import("cloudflare:workers")).env as { DB?: D1Database })
            .DB;
        } catch {}
        if (!db)
          return paperJson({ error: "unavailable" }, 503, "private, no-store");
        const limit = Number(
          new URL(request.url).searchParams.get("limit") ?? PAPERS_LIST_DEFAULT
        );
        try {
          const session = readSession(db);
          const [papers, catalog] = await Promise.all([
            listPapers(session, limit),
            loadPaperCatalog(session),
          ]);
          return withEtag(
            request,
            paperJson({ papers, catalog }, 200, PAPERS_CACHE_CONTROL)
          );
        } catch (error) {
          console.error("papers api failed", error);
          return paperJson(
            { error: "papers_failed" },
            500,
            "private, no-store"
          );
        }
      },
    },
  },
});
