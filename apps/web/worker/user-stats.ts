/**
 * Who uses AI;DR with an account, read from D1: signed-in accounts (the
 * `clerk_users` mirror), likes and dislikes (`item_votes`, one row per
 * signed-in reader per story), and email subscribers with their settings.
 * Served by `GET /api/admin/users/summary`.
 *
 * Anonymous readers have no row anywhere, on purpose: the iOS app and the site
 * send no identifier, so "anonymous" is only the request counters in
 * `client-usage.ts`. Every count here is a floor of people who chose to sign
 * in or subscribe.
 */

type Db = Pick<D1Database, "prepare">;

export interface UserStats {
  accounts: {
    total: number;
    live: number;
    signupsLast7Days: number;
    signupsByDay: { day: string; count: number }[];
  };
  votes: { total: number; voters: number; up: number; down: number };
  subscribers: {
    total: number;
    confirmed: number;
    settings: {
      lang: string;
      frequency: string;
      digestSize: number;
      count: number;
    }[];
  };
}

const num = (value: unknown): number => Number(value) || 0;

export async function userStats(db: Db, now = Date.now()): Promise<UserStats> {
  const weekAgo = Math.floor(now / 1000) - 7 * 86_400;
  const [accounts, byDay, votes, subs, settings] = await Promise.all([
    db
      .prepare(
        "SELECT COUNT(*) AS total, SUM(deleted_at IS NULL) AS live, SUM(deleted_at IS NULL AND created_at >= ?) AS recent FROM clerk_users"
      )
      .bind(weekAgo)
      .first<Record<string, unknown>>(),
    db
      .prepare(
        "SELECT date(created_at, 'unixepoch') AS day, COUNT(*) AS count FROM clerk_users WHERE deleted_at IS NULL GROUP BY day ORDER BY day DESC LIMIT 14"
      )
      .all<{ day: string; count: number }>(),
    db
      .prepare(
        "SELECT COUNT(*) AS total, COUNT(DISTINCT user_id) AS voters, SUM(value = 1) AS up, SUM(value = -1) AS down FROM item_votes"
      )
      .first<Record<string, unknown>>(),
    db
      .prepare(
        "SELECT COUNT(*) AS total, SUM(confirmed = 1) AS confirmed FROM subscribers"
      )
      .first<Record<string, unknown>>(),
    db
      .prepare(
        "SELECT lang, frequency, digest_size AS size, COUNT(*) AS count FROM subscribers GROUP BY lang, frequency, digest_size ORDER BY count DESC"
      )
      .all<{ lang: string; frequency: string; size: number; count: number }>(),
  ]);
  return {
    accounts: {
      total: num(accounts?.total),
      live: num(accounts?.live),
      signupsLast7Days: num(accounts?.recent),
      signupsByDay: (byDay.results ?? []).map((r) => ({
        day: r.day,
        count: num(r.count),
      })),
    },
    votes: {
      total: num(votes?.total),
      voters: num(votes?.voters),
      up: num(votes?.up),
      down: num(votes?.down),
    },
    subscribers: {
      total: num(subs?.total),
      confirmed: num(subs?.confirmed),
      settings: (settings.results ?? []).map((r) => ({
        lang: r.lang,
        frequency: r.frequency,
        digestSize: num(r.size),
        count: num(r.count),
      })),
    },
  };
}
