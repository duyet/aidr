import { type DbReader, readSession } from "./db";
import { withEtag } from "./etag";
import { apiErrorResponse } from "./locale-response";
import { resolveWorkerEnv } from "./system-api";

const BENCHMARKS_CACHE_CONTROL =
  "public, max-age=300, s-maxage=600, stale-while-revalidate=1800";

/**
 * The shared shell of the benchmark endpoints (`/api/models/compare`,
 * `/leaderboard`, `/pareto`): find D1, run `build`, answer JSON with an ETag
 * and the same cache policy as `/api/models`. The bodies are language
 * neutral (benchmark names stay in English), so there is no `lang`. `build`
 * returns a Response to answer an invalid request itself.
 */
export async function benchmarksApi(
  request: Request,
  context: unknown,
  build: (db: DbReader, params: URLSearchParams) => Promise<unknown | Response>
): Promise<Response> {
  const env = await resolveWorkerEnv<{ DB?: D1Database }>(context);
  if (!env?.DB)
    return apiErrorResponse(503, {
      error: "database_unavailable",
      message: "The model benchmarks database is unavailable.",
      message_vi: "Cơ sở dữ liệu benchmark model không khả dụng.",
    });
  try {
    const body = await build(
      readSession(env.DB),
      new URL(request.url).searchParams
    );
    if (body instanceof Response) return body;
    return withEtag(
      request,
      Response.json(body, {
        headers: { "Cache-Control": BENCHMARKS_CACHE_CONTROL },
      })
    );
  } catch (e) {
    console.error("model benchmarks:", e);
    return apiErrorResponse(500, {
      error: "query_failed",
      message: "The model benchmarks query failed.",
      message_vi: "Không thể truy vấn benchmark model.",
    });
  }
}

export function badBenchmark(): Response {
  return apiErrorResponse(400, {
    error: "unknown_benchmark",
    message: "benchmark is missing or not one of benchmark_defs[].id.",
    message_vi: "benchmark thiếu hoặc không nằm trong benchmark_defs[].id.",
  });
}
