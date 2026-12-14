import { createFileRoute } from "@tanstack/react-router";
import { TAG_LOGOS } from "../../lib/tag-logos";

const CACHE_CONTROL =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000";

export const Route = createFileRoute("/api/tag-logos")({
  server: {
    handlers: {
      GET: () =>
        Response.json(
          { logos: TAG_LOGOS },
          {
            headers: { "Cache-Control": CACHE_CONTROL },
          }
        ),
    },
  },
});
