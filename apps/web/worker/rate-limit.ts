import { sha256Hex } from "./hash.js";

type RateLimitColumn = "user_id" | "ip_hash";

interface RateLimitQuery {
  sql: string;
  params: unknown[];
}

export function buildRateLimitQuery(args: {
  table: string;
  column: RateLimitColumn;
  key: string;
  windowSec: number;
  now?: number;
}): RateLimitQuery {
  const now = args.now ?? Date.now();
  const since = now - args.windowSec * 1000;
  return {
    sql: `SELECT COUNT(*) as count FROM ${args.table} WHERE ${args.column} = ? AND created_at >= ?`,
    params: [args.key, since],
  };
}

export async function checkRateLimit(
  db: D1Database,
  args: {
    table: string;
    column: RateLimitColumn;
    key: string;
    windowSec: number;
    limit: number;
    now?: number;
  }
): Promise<boolean> {
  const { sql, params } = buildRateLimitQuery(args);
  const row = await db
    .prepare(sql)
    .bind(...params)
    .first<{ count: number }>();
  return (row?.count ?? 0) >= args.limit;
}

export async function hashIp(ip: string): Promise<string> {
  return sha256Hex(ip);
}

export const ONE_DAY_SEC = 24 * 60 * 60;

export async function pruneSubscribeAttempts(
  db: D1Database,
  nowMs = Date.now()
): Promise<void> {
  try {
    await db
      .prepare("DELETE FROM subscribe_attempts WHERE created_at < ?")
      .bind(nowMs - ONE_DAY_SEC * 1000)
      .run();
  } catch {}
}

export interface InsertLimits {
  table: "submissions" | "translation_suggestions";
  pendingStatuses: readonly string[];
  userId: string | null;
  ipHash: string | null;
  pendingLimit: number;
  userDailyLimit: number;
  ipDailyLimit: number;
  now?: number;
}

type ExceededLimit = "pending" | "daily" | "ip";

function pendingCountSql(args: InsertLimits): string {
  const statuses = args.pendingStatuses
    .map((status) => `'${status.replace(/'/g, "''")}'`)
    .join(", ");
  return `SELECT COUNT(*) AS count FROM ${args.table} WHERE user_id = ? AND status IN (${statuses})`;
}

export function buildInsertLimitGuard(args: InsertLimits): RateLimitQuery {
  const since = (args.now ?? Date.now()) - ONE_DAY_SEC * 1000;
  const t = args.table;
  return {
    sql: `(? IS NULL OR (${pendingCountSql(args)}) < ?)
      AND (? IS NULL OR (SELECT COUNT(*) FROM ${t} WHERE user_id = ? AND created_at >= ?) < ?)
      AND (? IS NULL OR (SELECT COUNT(*) FROM ${t} WHERE ip_hash = ? AND created_at >= ?) < ?)`,
    params: [
      args.userId,
      args.userId,
      args.pendingLimit,
      args.userId,
      args.userId,
      since,
      args.userDailyLimit,
      args.ipHash,
      args.ipHash,
      since,
      args.ipDailyLimit,
    ],
  };
}

export async function findExceededLimit(
  db: D1Database,
  args: InsertLimits
): Promise<ExceededLimit | null> {
  if (args.userId) {
    const row = await db
      .prepare(pendingCountSql(args))
      .bind(args.userId)
      .first<{ count: number }>();
    if ((row?.count ?? 0) >= args.pendingLimit) return "pending";
    const overDaily = await checkRateLimit(db, {
      table: args.table,
      column: "user_id",
      key: args.userId,
      windowSec: ONE_DAY_SEC,
      limit: args.userDailyLimit,
      now: args.now,
    });
    if (overDaily) return "daily";
  }
  if (args.ipHash) {
    const overIp = await checkRateLimit(db, {
      table: args.table,
      column: "ip_hash",
      key: args.ipHash,
      windowSec: ONE_DAY_SEC,
      limit: args.ipDailyLimit,
      now: args.now,
    });
    if (overIp) return "ip";
  }
  return null;
}

export const RATE_LIMIT_MESSAGES = {
  pending:
    "Too many pending items awaiting review — please wait before submitting more. / Bạn có quá nhiều mục đang chờ duyệt — vui lòng đợi trước khi gửi thêm.",
  daily:
    "You're submitting too fast — try again later. / Bạn gửi quá nhanh — thử lại sau.",
  ip: "Too many submissions from this network today — try again tomorrow. / Có quá nhiều lượt gửi từ mạng này hôm nay — vui lòng thử lại vào ngày mai.",
} as const;
