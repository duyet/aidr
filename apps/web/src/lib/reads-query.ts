import type { DbReader } from "./db";

export const READS_WINDOW_DAYS = 28;

export interface ReadTotal {
  name: string;
  reads: number;
}

export interface CategoryReads extends ReadTotal {
  items: number;
}

/** A story row is listed only from this many opens, so a count of one or two
 * readers can't single anyone out. `count` is hits, not readers, so a channel
 * with a handful of readers (email, telegram, extension) needs a higher floor
 * or a few opens could be one reader. Broadcast channels use the default. */
export const TOP_STORIES_MIN_OPENS = 3;
export const TOP_STORIES_MIN_OPENS_BY_CHANNEL: Readonly<
  Record<string, number>
> = { email: 10, telegram: 10, extension: 10 };
export const TOP_STORIES_WINDOW_DAYS = 7;
export const TOP_STORIES_PER_CHANNEL = 5;

export interface TopStory {
  id: string;
  title: string;
  opens: number;
  outbound: number;
}

export interface ChannelTopStories {
  channel: string;
  stories: TopStory[];
}

/** A post's platform numbers on the latest day `post_stats` has one for it.
 * `impressions` is reach on Facebook and the view count on YouTube; a null
 * column was not reported by the platform, it is not zero. `opens` is the
 * story's first-party opens from that channel (none for a video). */
export interface PostStat {
  ref: string;
  day: string;
  title: string | null;
  impressions: number | null;
  clicks: number | null;
  opens: number | null;
}

export interface ChannelPostStats {
  channel: string;
  posts: PostStat[];
}

export const POST_STATS_PER_CHANNEL = 5;

export interface SystemReads {
  window_days: number;
  total: number;
  by_category: CategoryReads[];
  by_channel: ReadTotal[];
  by_kind: ReadTotal[];
  top_stories: ChannelTopStories[];
  post_stats: ChannelPostStats[];
}

const WINDOW = `FROM item_reads r JOIN items i ON i.id = r.item_id
  WHERE r.day >= date('now', ?1)`;

const CATEGORY_SQL = `SELECT COALESCE(i.category, 'Uncategorized') AS name,
    SUM(r.count) AS reads, COUNT(DISTINCT r.item_id) AS items
  ${WINDOW} GROUP BY name ORDER BY reads DESC, name`;
const CHANNEL_SQL = `SELECT r.channel AS name, SUM(r.count) AS reads
  ${WINDOW} GROUP BY name ORDER BY reads DESC, name`;
const KIND_SQL = `SELECT r.kind AS name, SUM(r.count) AS reads
  ${WINDOW} GROUP BY name ORDER BY reads DESC, name`;

// Reads on a merged id count for its canonical, as in READ_COUNT_COLUMN.
const MIN_OPENS_CASE = `CASE f.channel ${Object.entries(
  TOP_STORIES_MIN_OPENS_BY_CHANNEL
)
  .map(([channel, min]) => `WHEN '${channel}' THEN ${Number(min)}`)
  .join(" ")} ELSE ?2 END`;

const TOP_STORIES_SQL = `WITH folded AS (
    SELECT COALESCE(m.duplicate_of, r.item_id) AS id, r.channel,
      SUM(CASE WHEN r.kind = 'open' THEN r.count ELSE 0 END) AS opens,
      SUM(CASE WHEN r.kind = 'outbound' THEN r.count ELSE 0 END) AS outbound
    FROM item_reads r
    LEFT JOIN items m ON m.id = r.item_id AND m.status = 'merged'
    WHERE r.day >= date('now', ?1)
    GROUP BY 1, 2
  ), ranked AS (
    SELECT f.id, f.channel, f.opens, f.outbound, i.title,
      ROW_NUMBER() OVER (
        PARTITION BY f.channel ORDER BY f.opens DESC, f.outbound DESC, f.id
      ) AS rn
    FROM folded f JOIN items i ON i.id = f.id AND i.status = 'published'
    WHERE f.opens >= ${MIN_OPENS_CASE}
  )
  SELECT id, channel, title, opens, outbound FROM ranked
  WHERE rn <= ?3 ORDER BY channel, rn`;

// One row per post: its latest `post_stats` day in the window, titled from the
// story it linked (notifications.message_id -> items) or the day video.
// `opens` is that story's opens from the post's own channel (facebook-en ->
// facebook), the landings the per-post utm_content tags.
const POST_STATS_SQL = `WITH latest AS (
    SELECT channel, ref, MAX(day) AS day FROM post_stats
    WHERE day >= date('now', ?1) GROUP BY channel, ref
  ), posts AS (
    SELECT s.channel, s.ref, s.day, s.impressions, s.clicks,
      COALESCE(i.title, (
        SELECT CASE WHEN s.ref IN (d.youtube_id, d.short_id)
          THEN d.title ELSE d.title_vi END
        FROM day_videos d
        WHERE s.ref IN (d.youtube_id, d.short_id, d.youtube_id_vi, d.short_id_vi)
        LIMIT 1
      )) AS title,
      (SELECT SUM(r.count) FROM item_reads r
        WHERE r.item_id = n.item_id AND r.kind = 'open'
          AND r.channel = CASE WHEN s.channel LIKE 'facebook%'
            THEN 'facebook' ELSE s.channel END) AS opens
    FROM latest l
    JOIN post_stats s ON s.channel = l.channel AND s.ref = l.ref AND s.day = l.day
    LEFT JOIN notifications n ON n.channel = s.channel AND n.message_id = s.ref
    LEFT JOIN items i ON i.id = n.item_id
  ), ranked AS (
    SELECT *, ROW_NUMBER() OVER (
        PARTITION BY channel
        ORDER BY impressions IS NULL, impressions DESC, ref
      ) AS rn
    FROM posts
  )
  SELECT channel, ref, day, title, impressions, clicks, opens FROM ranked
  WHERE rn <= ?2 ORDER BY channel, rn`;

function groupPostStats(
  rows: (PostStat & { channel: string })[]
): ChannelPostStats[] {
  const byChannel = new Map<string, PostStat[]>();
  for (const { channel, ...post } of rows) {
    const list = byChannel.get(channel) ?? [];
    list.push(post);
    byChannel.set(channel, list);
  }
  return [...byChannel].map(([channel, posts]) => ({ channel, posts }));
}

function groupTopStories(
  rows: (TopStory & { channel: string })[]
): ChannelTopStories[] {
  const byChannel = new Map<string, TopStory[]>();
  for (const { channel, ...story } of rows) {
    const list = byChannel.get(channel) ?? [];
    list.push(story);
    byChannel.set(channel, list);
  }
  const opens = (c: ChannelTopStories) =>
    c.stories.reduce((sum, s) => sum + s.opens, 0);
  return [...byChannel]
    .map(([channel, stories]) => ({ channel, stories }))
    .sort((a, b) => opens(b) - opens(a) || a.channel.localeCompare(b.channel));
}

export async function loadSystemReads(db: DbReader): Promise<SystemReads> {
  const offset = `-${READS_WINDOW_DAYS - 1} days`;
  const batch = await db.batch([
    db.prepare(CATEGORY_SQL).bind(offset),
    db.prepare(CHANNEL_SQL).bind(offset),
    db.prepare(KIND_SQL).bind(offset),
    db
      .prepare(TOP_STORIES_SQL)
      .bind(
        `-${TOP_STORIES_WINDOW_DAYS - 1} days`,
        TOP_STORIES_MIN_OPENS,
        TOP_STORIES_PER_CHANNEL
      ),
    db.prepare(POST_STATS_SQL).bind(offset, POST_STATS_PER_CHANNEL),
  ]);
  const [categories, channels, kinds, tops, posts] = batch.map(
    (r) => r?.results ?? []
  );
  const byKind = kinds as ReadTotal[];
  return {
    window_days: READS_WINDOW_DAYS,
    total: byKind.reduce((sum, k) => sum + k.reads, 0),
    by_category: categories as CategoryReads[],
    by_channel: channels as ReadTotal[],
    by_kind: byKind,
    top_stories: groupTopStories(tops as (TopStory & { channel: string })[]),
    post_stats: groupPostStats(posts as (PostStat & { channel: string })[]),
  };
}
