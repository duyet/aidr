import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import {
  getLeaderboard,
  getModelComparison,
  getPareto,
  type Leaderboard,
  type ModelComparison,
  type Pareto,
  parseCompareIds,
} from "./model-benchmarks";

async function db(): Promise<D1Database | undefined> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB?: D1Database }).DB;
}

/** `GET /api/models/compare` for the compare page. */
export const fetchModelComparison = createServerFn({ method: "GET" })
  .validator((input: { ids: string[] }) => input)
  .handler(async ({ data }): Promise<ModelComparison | null> => {
    const binding = await db();
    const keys = parseCompareIds(data.ids.join(","));
    if (!binding || keys.length === 0) return null;
    try {
      return await getModelComparison(readSession(binding), keys);
    } catch (error) {
      console.error("model compare failed", error);
      throw new Error("models_unavailable");
    }
  });

/** The leaderboard and the score-versus-cost chart of one benchmark. */
export const fetchBenchmarkBoard = createServerFn({ method: "GET" })
  .validator(
    (input: { benchmark: string; source?: string; x?: string }) => input
  )
  .handler(
    async ({
      data,
    }): Promise<{ board: Leaderboard; pareto: Pareto } | null> => {
      const binding = await db();
      if (!binding) return null;
      try {
        const session = readSession(binding);
        const [board, pareto] = await Promise.all([
          getLeaderboard(session, {
            benchmark: data.benchmark,
            source: data.source,
            limit: 25,
          }),
          getPareto(session, {
            benchmark: data.benchmark,
            source: data.source,
            x: data.x,
          }),
        ]);
        return board && pareto ? { board, pareto } : null;
      } catch (error) {
        console.error("model leaderboard failed", error);
        throw new Error("models_unavailable");
      }
    }
  );
