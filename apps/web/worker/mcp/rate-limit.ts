// Anonymous MCP read limit (#227): POST /api/mcp runs D1 queries with caller-chosen arguments, unauthenticated.
// Reuses worker/rate-limit.ts over subscribe_attempts (migration 0015); the "mcp-read:" key prefix keeps
// these rows apart from subscribe and admin-fail rows.

import { checkRateLimit, hashIp } from "../rate-limit.js";

// Sized for a real agent (about 5 calls per session) with burst headroom.
export const MCP_READ_LIMIT = 60;
export const MCP_READ_WINDOW_SEC = 60;
export const MCP_READ_RETRY_AFTER_SEC = MCP_READ_WINDOW_SEC;

const KEY_PREFIX = "mcp-read:";
const TABLE = "subscribe_attempts";

async function readKey(request: Request): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  return `${KEY_PREFIX}${await hashIp(ip)}`;
}

type McpReadLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSec: number };

export async function checkAnonymousMcpReadLimit(
  request: Request,
  db: D1Database,
  now = Date.now()
): Promise<McpReadLimitResult> {
  const key = await readKey(request);
  let blocked: boolean;
  try {
    blocked = await checkRateLimit(db, {
      table: TABLE,
      column: "ip_hash",
      key,
      windowSec: MCP_READ_WINDOW_SEC,
      limit: MCP_READ_LIMIT,
      now,
    });
  } catch {
    // Fail closed: failing open here would let anyone through (the admin limiter's fail-open only lets a credentialed operator through).
    console.error(
      JSON.stringify({
        event: "mcp.read_limit_unavailable",
        errorType: "D1Error",
      })
    );
    return { ok: false, retryAfterSec: MCP_READ_RETRY_AFTER_SEC };
  }
  if (blocked) {
    return { ok: false, retryAfterSec: MCP_READ_RETRY_AFTER_SEC };
  }
  try {
    await db
      .prepare(`INSERT INTO ${TABLE} (ip_hash, created_at) VALUES (?, ?)`)
      .bind(key, now)
      .run();
  } catch {
    // The counter read above already succeeded, so the table exists; a
    // failed write means we simply under-count this one request rather
    // than failing a legitimate read.
  }
  return { ok: true, remaining: MCP_READ_LIMIT - 1 };
}

export function mcpReadLimitHeaders(remaining: number): HeadersInit {
  return {
    "X-RateLimit-Limit": String(MCP_READ_LIMIT),
    "X-RateLimit-Remaining": String(Math.max(0, remaining)),
    "X-RateLimit-Window-Sec": String(MCP_READ_WINDOW_SEC),
  };
}
