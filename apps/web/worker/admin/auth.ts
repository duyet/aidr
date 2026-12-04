import {
  getBearerToken,
  timingSafeEqualStrings,
} from "@aidr/libs/workers-auth";
import { checkRateLimit, hashIp, ONE_DAY_SEC } from "../rate-limit.js";
import type { Env } from "../types.js";
import { isClerkAdmin, verifyClerkToken } from "./clerk.js";

const ADMIN_FAIL_LIMIT = 10;

async function adminFailKey(request: Request): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  return `admin-fail:${await hashIp(ip)}`;
}

export async function checkAdminAuthRateLimit(
  request: Request,
  env: Env
): Promise<Response | null> {
  if (!getBearerToken(request)) return null;
  try {
    const key = await adminFailKey(request);
    const blocked = await checkRateLimit(env.DB, {
      table: "subscribe_attempts",
      column: "ip_hash",
      key,
      windowSec: ONE_DAY_SEC,
      limit: ADMIN_FAIL_LIMIT,
    });
    if (blocked) {
      return Response.json({ error: "too many attempts" }, { status: 429 });
    }
  } catch {
    // subscribe_attempts table may be absent in test stubs
  }
  return null;
}

export async function recordAdminAuthFailure(
  request: Request,
  env: Env
): Promise<void> {
  if (!getBearerToken(request)) return;
  const key = await adminFailKey(request);
  try {
    await env.DB.prepare(
      "INSERT INTO subscribe_attempts (ip_hash, created_at) VALUES (?, ?)"
    )
      .bind(key, Date.now())
      .run();
  } catch {
    // subscribe_attempts table may not exist yet
  }
}

export function checkAuth(request: Request, env: Env): Response | null {
  if (!env.NEWS_ADMIN_TOKEN) {
    return Response.json({ error: "admin API disabled" }, { status: 500 });
  }

  const token = getBearerToken(request) ?? "";

  if (!timingSafeEqualStrings(token, env.NEWS_ADMIN_TOKEN)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  return null;
}

export async function adminActor(
  request: Request,
  env: Env
): Promise<string | null> {
  const token = getBearerToken(request);
  if (!token) return null;
  if (
    env.NEWS_ADMIN_TOKEN &&
    timingSafeEqualStrings(token, env.NEWS_ADMIN_TOKEN)
  ) {
    return "admin-token";
  }
  const payload = await verifyClerkToken(token, env);
  if (payload && isClerkAdmin(payload, env) && payload.sub) {
    return `clerk:${payload.sub}`.slice(0, 128);
  }
  return null;
}

type BearerKind = "admin" | "reader" | "invalid";

export async function classifyBearer(
  request: Request,
  env: Env
): Promise<BearerKind> {
  const token = getBearerToken(request);
  if (!token) return "invalid";

  if (
    env.NEWS_ADMIN_TOKEN &&
    timingSafeEqualStrings(token, env.NEWS_ADMIN_TOKEN)
  ) {
    return "admin";
  }

  const payload = await verifyClerkToken(token, env);
  if (!payload) return "invalid";
  return isClerkAdmin(payload, env) ? "admin" : "reader";
}

// Unlike checkAuth, no 500 when NEWS_ADMIN_TOKEN is unset: Clerk-only admin is a valid config.
export async function checkAdminAuth(
  request: Request,
  env: Env
): Promise<Response | null> {
  const rateLimited = await checkAdminAuthRateLimit(request, env);
  if (rateLimited) return rateLimited;
  const kind = await classifyBearer(request, env);
  if (kind === "admin") return null;
  if (kind === "invalid") await recordAdminAuthFailure(request, env);
  return Response.json({ error: "unauthorized" }, { status: 401 });
}
