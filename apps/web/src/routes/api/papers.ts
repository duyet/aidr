import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { withEtag } from "../../lib/etag";
import { PAPERS_CACHE_CONTROL, paperJson } from "../../lib/paper-api";
import { listPapers, PAPERS_LIST_DEFAULT } from "../../lib/paper-queries";

// type alias (not interface): TanStack routeTree.gen must re-export handler
// shapes; a non-exported interface triggers TS4023.
type HandlerArgs = { request: Request };

/**
 * `GET /api/papers?limit=N`: the newest paper-of-the-day picks, newest first
 * (default 14, at most 60). Language-neutral: each pick carries both
 * explainers, and a null one is not written yet, never the other language.
 * Contract: docs/decisions/paper-of-the-day.md.
 */
export const Route = createFileRoute("/api/papers")({
  server: {
    handlers: {
      GET: async ({ request }: HandlerArgs) => {
        let db: D1Database | undefined;
        try {
          db = ((await import("cloudflare:workers")).env as { DB?: D1Database })
            .DB;
        } catch {
          // not running in a workers runtime
        }
        if (!db)
          return paperJson({ error: "unavailable" }, 503, "private, no-store");
        const limit = Number(
          new URL(request.url).searchParams.get("limit") ?? PAPERS_LIST_DEFAULT
        );
        try {
          const papers = await listPapers(readSession(db), limit);
          return withEtag(
            request,
            paperJson({ papers }, 200, PAPERS_CACHE_CONTROL)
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
