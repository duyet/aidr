import { createFileRoute } from "@tanstack/react-router";
import { loadAbResults } from "../../lib/ab-result";
import { systemHandler, TRENDS_CACHE_CONTROL } from "../../lib/system-api";

export const Route = createFileRoute("/api/system/ab")({
  server: {
    handlers: {
      GET: async ({ context }: { context: any }) =>
        systemHandler(context, "ab", loadAbResults, {
          cacheControl: TRENDS_CACHE_CONTROL,
        }),
    },
  },
});
