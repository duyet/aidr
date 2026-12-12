import type { DbReader } from "./db";

export interface TrendingPost {
  id: string;
  lang: "en" | "vi";
  posted_at: number;
}

export const TRENDING_POSTS_WINDOW_SEC = 48 * 60 * 60;
export const TRENDING_POSTS_PER_LANG = 20;

export const CHANNEL_LANG = { telegram: "vi", "telegram-en": "en" } as const;

export async function getTrendingPosts(
  db: DbReader,
  nowMs: number = Date.now()
): Promise<TrendingPost[]> {
  try {
    const { results } = await db
      .prepare(
        `SELECT n.channel, n.item_id, n.posted_at
         FROM notifications n JOIN items i ON i.id = n.item_id
         WHERE n.channel IN ('telegram', 'telegram-en')
           AND n.status = 'sent'
           AND n.item_id NOT LIKE 'digest:%'
           AND n.posted_at >= ?
         ORDER BY n.posted_at DESC
         LIMIT 200`
      )
      .bind(nowMs - TRENDING_POSTS_WINDOW_SEC * 1000)
      .all<{ channel: string; item_id: string; posted_at: number }>();
    const perLang = { en: 0, vi: 0 };
    const posts: TrendingPost[] = [];
    for (const row of results ?? []) {
      const lang = CHANNEL_LANG[row.channel as keyof typeof CHANNEL_LANG];
      if (!lang || perLang[lang] >= TRENDING_POSTS_PER_LANG) continue;
      perLang[lang]++;
      posts.push({
        id: row.item_id,
        lang,
        posted_at: Math.floor(row.posted_at / 1000),
      });
    }
    return posts;
  } catch (error) {
    console.error("feed: trending_posts failed:", error);
    return [];
  }
}
