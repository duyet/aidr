import { createFileRoute } from "@tanstack/react-router";
import { logosForModels } from "../../lib/anyrouter";
import {
  MODELS_CACHE_CONTROL,
  resolveWorkerEnv,
  systemJson,
} from "../../lib/system-api";
import { getModelChains } from "../../lib/system-queries";

export const Route = createFileRoute("/api/system/models")({
  server: {
    handlers: {
      GET: async ({ context }: { context: any }) => {
        const env = await resolveWorkerEnv(context);
        const models = getModelChains(env ?? {});
        const logos = logosForModels([
          ...models.scoring,
          ...models.translation,
          ...models.tldr,
          ...models.decisions,
        ]);
        return systemJson({ models, logos }, MODELS_CACHE_CONTROL);
      },
    },
  },
});
