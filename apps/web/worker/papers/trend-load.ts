/**
 * The trend score of every paper in the 14-day window, read from D1 (DESIGN.md
 * §7). One pass of four reads, no fetch and no model call. The `paper-dossier`
 * step ranks with it; the `paper-trend` step (unit 5) will write its result.
 */
import {
  MAX_AGE_DAYS,
  newsStories,
  type StoryMember,
  type TrendInputs,
  type TrendResult,
  trendScore,
} from "./trend.js";

const DAY_MS = 86_400_000;
const TRENDING_FRESH_MS = 36 * 3_600_000;

export interface TrendCandidate {
  paperId: string;
  title: string;
  /** Up to 8 names, as the listing gave them. */
  authors: string[];
  firstSeenAt: number;
  dossierAt: number | null;
  dossierDue: number | null;
  inputs: TrendInputs;
  trend: TrendResult;
}

interface PaperRow {
  paper_id: string;
  title: string;
  authors: string;
  listed_on: string;
  upvotes: number;
  trending_at: number | null;
  trending_rank: number | null;
  first_seen_at: number;
  dossier_at: number | null;
  dossier_due: number | null;
}

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function jsonRecord(text: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const IN_WINDOW = "SELECT paper_id FROM papers WHERE listed_on >= ?";

/** Papers with a positive score, best first (ties by paper id). */
export async function loadTrendCandidates(
  db: D1Database,
  nowMs: number
): Promise<TrendCandidate[]> {
  const since = utcDay(nowMs - (MAX_AGE_DAYS + 1) * DAY_MS);
  const [papers, stories, models, sources] = await Promise.all([
    db
      .prepare(
        `SELECT paper_id, title, authors, listed_on, upvotes, trending_at, trending_rank,
                first_seen_at, dossier_at, dossier_due
         FROM papers WHERE listed_on >= ?`
      )
      .bind(since)
      .all<PaperRow>(),
    db
      .prepare(
        // Two joins, not one OR: for the OR, D1 read every merged item once per
        // story (1.67M rows) and the paper-deck step died of "D1 DB is overloaded".
        `WITH story AS (
           SELECT ps.paper_id AS paper_id, c.id AS story_id, c.published_at AS published_at,
                  COALESCE(c.llm_importance, 0) AS importance, c.source_id AS source_id, c.url AS url
           FROM paper_stories ps
           JOIN items i ON i.id = ps.item_id
           JOIN items c ON c.id = COALESCE(i.duplicate_of, i.id)
           WHERE c.status = 'published' AND ps.paper_id IN (${IN_WINDOW})
         )
         SELECT * FROM story
         UNION ALL
         SELECT s.paper_id, s.story_id, s.published_at, s.importance, m.source_id, m.url
         FROM story s JOIN items m ON m.duplicate_of = s.story_id AND m.status = 'merged'`
      )
      .bind(since)
      .all<{
        paper_id: string;
        story_id: string;
        published_at: number;
        importance: number;
        source_id: string;
        url: string;
      }>(),
    db
      .prepare(
        `SELECT pm.paper_id AS paper_id, mr.released_at AS released_at
         FROM paper_models pm JOIN model_releases mr ON mr.key = pm.model_key
         WHERE pm.paper_id IN (${IN_WINDOW})`
      )
      .bind(since)
      .all<{ paper_id: string; released_at: number }>(),
    db
      .prepare(
        `SELECT paper_id, kind, facts FROM paper_sources
         WHERE kind IN ('hf', 'x') AND paper_id IN (${IN_WINDOW})`
      )
      .bind(since)
      .all<{ paper_id: string; kind: string; facts: string }>(),
  ]);

  const members = new Map<string, StoryMember[]>();
  for (const s of stories.results ?? []) {
    const list = members.get(s.paper_id) ?? [];
    list.push({
      paperId: s.paper_id,
      storyId: s.story_id,
      publishedAt: s.published_at,
      importance: s.importance,
      sourceId: s.source_id,
      url: s.url,
    });
    members.set(s.paper_id, list);
  }
  const newModels = new Map<string, number>();
  for (const m of models.results ?? [])
    if (m.released_at * 1000 > nowMs - MAX_AGE_DAYS * DAY_MS)
      newModels.set(m.paper_id, (newModels.get(m.paper_id) ?? 0) + 1);
  const stars = new Map<string, number>();
  const likes = new Map<string, number>();
  for (const s of sources.results ?? []) {
    const facts = jsonRecord(s.facts);
    if (s.kind === "hf") stars.set(s.paper_id, Number(facts.githubStars) || 0);
    else if (facts.isAuthor === true)
      likes.set(
        s.paper_id,
        (likes.get(s.paper_id) ?? 0) + (Number(facts.likes) || 0)
      );
  }

  const out: TrendCandidate[] = [];
  for (const p of papers.results ?? []) {
    const news = newsStories(members.get(p.paper_id) ?? []);
    const fresh =
      p.trending_at !== null &&
      p.trending_at * 1000 > nowMs - TRENDING_FRESH_MS;
    const inputs: TrendInputs = {
      listedOn: p.listed_on,
      hfUpvotes: p.upvotes,
      hfTrendingRank: fresh ? p.trending_rank : null,
      githubStars: stars.get(p.paper_id) ?? 0,
      xLikes: likes.get(p.paper_id) ?? 0,
      storyCount: news.length,
      storyImportance: Math.max(0, ...news.map((s) => s.importance)),
      newModelCount: newModels.get(p.paper_id) ?? 0,
    };
    const trend = trendScore(inputs, nowMs);
    if (trend.score <= 0) continue;
    out.push({
      paperId: p.paper_id,
      title: p.title,
      authors: jsonStrings(p.authors),
      firstSeenAt: p.first_seen_at,
      dossierAt: p.dossier_at,
      dossierDue: p.dossier_due,
      inputs,
      trend,
    });
  }
  return out.sort(
    (a, b) =>
      b.trend.score - a.trend.score || a.paperId.localeCompare(b.paperId)
  );
}

/** How many recent Papers of the day are read whatever their rank. */
const PICKS = 3;

/**
 * The papers a run may read and draw: the latest Papers of the day, newest
 * first, then the top `size` of the rest. The pick is chosen on other signals
 * than the trend score, and its page shows the slides and the picture.
 */
export async function paperPool(
  db: D1Database,
  candidates: readonly TrendCandidate[],
  size: number
): Promise<TrendCandidate[]> {
  const { results } = await db
    .prepare(
      "SELECT paper_id FROM paper_of_day WHERE paper_id IS NOT NULL ORDER BY date DESC LIMIT ?"
    )
    .bind(PICKS)
    .all<{ paper_id: string }>();
  const picks = (results ?? []).flatMap(
    (r) => candidates.find((c) => c.paperId === r.paper_id) ?? []
  );
  return [
    ...picks,
    ...candidates.filter((c) => !picks.includes(c)).slice(0, size),
  ];
}

function jsonStrings(text: string): string[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v)
      ? v.filter((s): s is string => typeof s === "string")
      : [];
  } catch {
    return [];
  }
}
