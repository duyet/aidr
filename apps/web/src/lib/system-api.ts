import { type DbReader, readSession } from "./db";

export const SYSTEM_CACHE_CONTROL =
  "public, max-age=30, s-maxage=120, stale-while-revalidate=600";
export const MODELS_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
export const ACCOUNTS_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";
export const AUDIENCE_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

export const TRENDS_CACHE_CONTROL =
  "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

export async function resolveWorkerEnv<E = any>(
  context: any
): Promise<E | undefined> {
  let env =
    context?.cloudflare?.env || context?.env || (globalThis as any).CF_ENV;
  if (!env?.DB) {
    try {
      env = (await import("cloudflare:workers")).env;
    } catch {}
  }
  return env;
}

export async function systemDb(context: any): Promise<DbReader | undefined> {
  const env = await resolveWorkerEnv(context);
  return env?.DB ? readSession(env.DB) : undefined;
}

export function systemJson(
  data: unknown,
  cacheControl = SYSTEM_CACHE_CONTROL
): Response {
  return Response.json(data, {
    headers: { "Cache-Control": cacheControl },
  });
}

export async function systemHandler(
  context: any,
  tag: string,
  load: (db: DbReader) => Promise<unknown>,
  opts: { cacheControl?: string } = {}
): Promise<Response> {
  const db = await systemDb(context);
  if (!db) {
    return Response.json(
      { error: "D1 binding DB not configured" },
      { status: 500 }
    );
  }
  try {
    return systemJson(await load(db), opts.cacheControl);
  } catch (e) {
    console.error(`system/${tag}:`, e);
    return Response.json({ error: "query failed" }, { status: 500 });
  }
}
