import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import { getModelReleases, type ModelReleasesResponse } from "./model-releases";
import type { Lang } from "./types";

async function db(): Promise<D1Database | undefined> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB?: D1Database }).DB;
}

export const fetchModelReleases = createServerFn({ method: "GET" })
  .validator((input: { lang: Lang }) => input)
  .handler(async ({ data }): Promise<ModelReleasesResponse> => {
    const lang: Lang = data.lang === "vi" ? "vi" : "en";
    const binding = await db();
    if (!binding) return { lang, days: 14, before: null, releases: [] };
    try {
      return await getModelReleases(readSession(binding), { lang });
    } catch (error) {
      console.error("models page failed", error);
      throw new Error("models_unavailable");
    }
  });
