import { createFileRoute } from "@tanstack/react-router";
import { currentMonth, parseMonth } from "../../lib/calendar";
import { getCalendarMonth } from "../../lib/calendar-queries";
import { readSession } from "../../lib/db";

// type alias (not interface): TanStack routeTree.gen must re-export handler
// shapes; a non-exported interface triggers TS4023.
type HandlerArgs = { request: Request };

const CURRENT_MONTH_CACHE =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
const PAST_MONTH_CACHE =
  "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";

function json(body: unknown, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * `GET /api/calendar?month=YYYY-MM`: one month of the edition calendar, the
 * same data as `/calendar`. Per day: story count, the lead story's id,
 * title, `title_vi` (null when not translated, never English), picture and
 * tags, two runner-up titles and the top categories. No `month` means the
 * current month; a malformed or future month is a 400. Read by the iPhone
 * app's Calendar tab in one request instead of one per day.
 */
export const Route = createFileRoute("/api/calendar")({
  server: {
    handlers: {
      GET: async ({ request }: HandlerArgs) => {
        const nowMs = Date.now();
        const last = currentMonth(nowMs);
        const raw = new URL(request.url).searchParams.get("month");
        const month = raw === null ? last : parseMonth(raw, nowMs);
        if (!month) {
          return json({ error: "bad_month" }, 400, "private, no-store");
        }
        let db: D1Database | undefined;
        try {
          db = ((await import("cloudflare:workers")).env as { DB?: D1Database })
            .DB;
        } catch {
          // not running in a workers runtime
        }
        if (!db) {
          return json({ error: "unavailable" }, 503, "private, no-store");
        }
        try {
          const body = await getCalendarMonth(readSession(db), month, last);
          return json(
            body,
            200,
            month === last ? CURRENT_MONTH_CACHE : PAST_MONTH_CACHE
          );
        } catch (error) {
          console.error("calendar api failed", error);
          return json({ error: "calendar_failed" }, 500, "private, no-store");
        }
      },
    },
  },
});
