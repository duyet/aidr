import type { Env } from "../types.js";
import { getYoutubeAccessToken, YoutubeTokenError } from "../youtube-token.js";

/**
 * Daily view counts for the day videos on YouTube, into `post_stats`
 * (migration 0073, #837). One row per video and UTC day, holding the lifetime
 * `viewCount` YouTube reports that day, in `impressions`. `clicks` stays
 * NULL: the Data API has no click count (Analytics API only).
 *
 * It reuses the Worker's own OAuth token (`getYoutubeAccessToken`, scope
 * `youtube`), so it needs no key of its own. `videos.list?part=statistics`
 * takes up to 50 ids, so one call covers the window. Like the Facebook read
 * path, a failed call still writes a NULL row per video, so the daily gate
 * holds and YouTube is not asked again until tomorrow. A missing credential
 * writes nothing: there is nothing to retry. A NULL column means "not
 * reported", never zero.
 */

const YOUTUBE_STATS_CHANNEL = "youtube";
const YOUTUBE_STATS_WINDOW_DAYS = 28;
/** `videos.list` accepts at most 50 ids per call. */
export const YOUTUBE_STATS_MAX_VIDEOS = 50;
const VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos";

/** The caller passes the whole `Env`; the token read takes its YouTube keys from it. */
export type YoutubeStatsEnv = Pick<Env, "DB">;

type YoutubeStatsResult =
  | { status: "unconfigured" }
  | { status: "skipped"; reason: string }
  | { status: "synced"; videos: number }
  | { status: "stopped"; reason: string; videos: number };

interface DayVideoIds {
  youtube_id: string | null;
  short_id: string | null;
  youtube_id_vi: string | null;
  short_id_vi: string | null;
}

const UPSERT_SQL = `INSERT INTO post_stats (channel, ref, day, impressions, clicks)
  VALUES (?, ?, ?, ?, NULL)
  ON CONFLICT(channel, ref, day) DO UPDATE SET
    impressions = excluded.impressions,
    clicks = excluded.clicks`;

async function readViewCounts(
  fetcher: typeof fetch,
  accessToken: string,
  ids: string[]
): Promise<{ counts: Map<string, number>; stop?: string }> {
  const counts = new Map<string, number>();
  let res: Response;
  try {
    res = await fetcher(
      `${VIDEOS_URL}?part=statistics&maxResults=${ids.length}&id=${ids.map(encodeURIComponent).join(",")}`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15_000),
      }
    );
  } catch {
    return { counts, stop: "videos.list request failed" };
  }
  if (!res.ok) return { counts, stop: `videos.list HTTP ${res.status}` };
  const body = (await res.json().catch(() => null)) as {
    items?: { id?: unknown; statistics?: { viewCount?: unknown } }[];
  } | null;
  for (const item of body?.items ?? []) {
    const views = Number(item.statistics?.viewCount);
    if (typeof item.id === "string" && Number.isFinite(views)) {
      counts.set(item.id, views);
    }
  }
  return { counts };
}

export async function syncYoutubePostStats(
  env: YoutubeStatsEnv,
  opts: {
    now?: number;
    fetcher?: typeof fetch;
    getAccessToken?: (env: YoutubeStatsEnv) => Promise<string>;
  } = {}
): Promise<YoutubeStatsResult> {
  const now = opts.now ?? Date.now();
  const day = new Date(now).toISOString().slice(0, 10);

  const done = await env.DB.prepare(
    "SELECT 1 AS ok FROM post_stats WHERE channel = ?1 AND day = ?2 LIMIT 1"
  )
    .bind(YOUTUBE_STATS_CHANNEL, day)
    .first<{ ok: number }>();
  if (done) return { status: "skipped", reason: "synced today" };

  const since = new Date(now - YOUTUBE_STATS_WINDOW_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const rows = await env.DB.prepare(
    `SELECT youtube_id, short_id, youtube_id_vi, short_id_vi FROM day_videos
     WHERE date >= ?1 ORDER BY date DESC`
  )
    .bind(since)
    .all<DayVideoIds>();
  const ids = [
    ...new Set(
      (rows.results ?? [])
        .flatMap((r) => [
          r.youtube_id,
          r.short_id,
          r.youtube_id_vi,
          r.short_id_vi,
        ])
        .filter((id): id is string => Boolean(id))
    ),
  ].slice(0, YOUTUBE_STATS_MAX_VIDEOS);
  if (ids.length === 0) return { status: "skipped", reason: "no videos" };

  let counts = new Map<string, number>();
  let stop: string | undefined;
  try {
    const accessToken = await (opts.getAccessToken
      ? opts.getAccessToken(env)
      : getYoutubeAccessToken(env as Env).then((t) => t.accessToken));
    ({ counts, stop } = await readViewCounts(
      opts.fetcher ?? fetch,
      accessToken,
      ids
    ));
  } catch (error) {
    if (error instanceof YoutubeTokenError && error.code === "not_configured") {
      return { status: "unconfigured" };
    }
    stop =
      error instanceof YoutubeTokenError ? error.message : "token read failed";
  }

  await env.DB.batch(
    ids.map((id) =>
      env.DB.prepare(UPSERT_SQL).bind(
        YOUTUBE_STATS_CHANNEL,
        id,
        day,
        counts.get(id) ?? null
      )
    )
  );

  if (stop) {
    console.warn(`youtube post stats stopped: ${stop}`);
    return { status: "stopped", reason: stop, videos: ids.length };
  }
  return { status: "synced", videos: ids.length };
}
