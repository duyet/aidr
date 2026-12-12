import { createFileRoute } from "@tanstack/react-router";
import { loadAudienceStats } from "../../lib/audience-queries";
import { AUDIENCE_CACHE_CONTROL, systemHandler } from "../../lib/system-api";

export const Route = createFileRoute("/api/system/audience")({
  server: {
    handlers: {
      GET: async ({ context }: { context: any }) =>
        systemHandler(context, "audience", loadAudienceStats, {
          cacheControl: AUDIENCE_CACHE_CONTROL,
        }),
    },
  },
});
