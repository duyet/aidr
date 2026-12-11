import { createFileRoute } from "@tanstack/react-router";
import { readSession } from "../../lib/db";
import { withEtag } from "../../lib/etag";
import { PAPERS_CACHE_CONTROL, paperJson } from "../../lib/paper-api";
import { loadPaper } from "../../lib/paper-queries";

type HandlerArgs = { request: Request; params: { date: string } };

/** `GET /api/papers/YYYY-MM-DD`: one date's pick (same object as in
 *  `/api/papers`), or 404 `paper_not_found`. */
export const Route = createFileRoute("/api/papers/$date")({
  server: {
    handlers: {
      GET: async ({ request, params }: HandlerArgs) => {
        let db: D1Database | undefined;
        try {
          db = ((await import("cloudflare:workers")).env as { DB?: D1Database })
            .DB;
        } catch {
          // not running in a workers runtime
        }
        if (!db)
          return paperJson({ error: "unavailable" }, 503, "private, no-store");
        try {
          const paper = await loadPaper(readSession(db), params.date);
          if (!paper)
            return paperJson(
              { error: "paper_not_found" },
              404,
              "private, no-store"
            );
          return withEtag(request, paperJson(paper, 200, PAPERS_CACHE_CONTROL));
        } catch (error) {
          console.error("paper api failed", error);
          return paperJson({ error: "paper_failed" }, 500, "private, no-store");
        }
      },
    },
  },
});
