import { createServerFn } from "@tanstack/react-start";
import { MODEL_HISTORY_CREDIT } from "../../worker/model-releases/epoch.js";
import { readSession } from "./db";
import { benchmarkCatalog } from "./model-benchmarks";
import {
  getModelReleases,
  type ModelReleaseFilter,
  type ModelReleasesResponse,
  NO_CRITERIA,
  parseModelReleaseFilter,
} from "./model-releases";
import type { Lang } from "./types";

async function db(): Promise<D1Database | undefined> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB?: D1Database }).DB;
}

/** One page of the model release history, as `GET /api/models` gives it. */
export const fetchModelReleases = createServerFn({ method: "GET" })
  .validator(
    (input: { lang: Lang; filter?: ModelReleaseFilter; before?: string }) =>
      input
  )
  .handler(async ({ data }): Promise<ModelReleasesResponse> => {
    const lang: Lang = data.lang === "vi" ? "vi" : "en";
    const filter = parseModelReleaseFilter(data.filter);
    const before =
      data.before && /^\d{4}-\d{2}-\d{2}$/.test(data.before)
        ? data.before
        : undefined;
    const binding = await db();
    if (!binding)
      return {
        lang,
        days: null,
        before: before ?? null,
        filter,
        criteria: NO_CRITERIA,
        facets: null,
        next_before: null,
        credit: MODEL_HISTORY_CREDIT,
        ...benchmarkCatalog(),
        releases: [],
      };
    try {
      return await getModelReleases(readSession(binding), {
        lang,
        filter,
        before,
      });
    } catch (error) {
      console.error("models page failed", error);
      throw new Error("models_unavailable");
    }
  });
