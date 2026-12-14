#!/usr/bin/env tsx
/**
 * Read-only replay of the paper trend score (DESIGN.md section 7, unit 2).
 * Reads the remote D1 papers catalog (papers, paper_stories, paper_models,
 * items, model_releases) over the last 90 days with SELECTs only, ranks it as
 * of 7 sample days and prints the top 10 of each with every input's
 * contribution. Nothing is written to D1 or anywhere but the output file.
 *
 *   pnpm --filter @aidr/web exec tsx scripts/paper-trend-replay.ts \
 *     [--out <file>] [--cache <file>] [--refresh]
 *
 * KNOWN BIAS. Upvotes are final values, not the values on each sample day, and
 * the catalog keeps no stars, x likes or trending rank history. So an older
 * sample day sees upvotes its papers had not yet earned, and the trending
 * rank is only used on the latest day. D1 holds no PwC methods or X likes yet:
 * the "absent" tables leave them out, the "assumed" tables fill them with
 * made-up values (see assumed()) to show how the ranking moves when they land.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  newsStories,
  TREND_WEIGHTS,
  type TrendInputs,
  type TrendResult,
  type TrendWeights,
  trendScore,
} from "../worker/papers/trend";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DAY = 86_400_000;
const WINDOW_DAYS = 90;
/** Days back from the latest day: spread over the window, dense near now. */
const SAMPLE_OFFSETS = [0, 3, 7, 14, 30, 60, 85];
/** The weights DESIGN.md section 7 first guessed; the replay shows what changed. */
const DESIGN_WEIGHTS: TrendWeights = { ...TREND_WEIGHTS, halfLifeDays: 3 };

interface PaperRow {
  paper_id: string;
  title: string;
  listed_on: string;
  upvotes: number;
  trending_at: number | null;
  trending_rank: number | null;
}
interface StoryRow {
  paper_id: string;
  story_id: string;
  published_at: number;
  importance: number;
  source_id: string;
  url: string;
}
interface ModelRow {
  paper_id: string;
  name: string;
  released_at: number;
}
interface Data {
  fetchedAt: number;
  papers: PaperRow[];
  stories: StoryRow[];
  models: ModelRow[];
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function select<T>(sql: string): T[] {
  const out = execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "DB", "--remote", "--json", "--command", sql],
    {
      cwd: WEB,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    }
  );
  const parsed = JSON.parse(out) as { results: T[] }[];
  return parsed[0]?.results ?? [];
}

function load(): Data {
  const cache = arg("--cache");
  if (cache && !process.argv.includes("--refresh") && existsSync(cache))
    return JSON.parse(readFileSync(cache, "utf8")) as Data;
  const since = "date('now','-" + (WINDOW_DAYS + 14) + " days')";
  const inWindow = "SELECT paper_id FROM papers WHERE listed_on >= " + since;
  const papers = select<PaperRow>(
    "SELECT paper_id, title, listed_on, upvotes, trending_at, trending_rank FROM papers WHERE listed_on >= " +
      since
  );
  // One row per member of each linked cluster: the published item and the items merged into it.
  const stories = select<StoryRow>(
    "SELECT ps.paper_id AS paper_id, c.id AS story_id, c.published_at AS published_at, COALESCE(c.llm_importance, 0) AS importance, m.source_id AS source_id, m.url AS url " +
      "FROM paper_stories ps JOIN items i ON i.id = ps.item_id JOIN items c ON c.id = COALESCE(i.duplicate_of, i.id) " +
      "JOIN items m ON m.id = c.id OR (m.duplicate_of = c.id AND m.status = 'merged') " +
      "WHERE c.status = 'published' AND ps.paper_id IN (" +
      inWindow +
      ")"
  );
  const models = select<ModelRow>(
    "SELECT pm.paper_id AS paper_id, mr.name AS name, mr.released_at AS released_at " +
      "FROM paper_models pm JOIN model_releases mr ON mr.key = pm.model_key WHERE pm.paper_id IN (" +
      inWindow +
      ")"
  );
  const data: Data = { fetchedAt: Date.now(), papers, stories, models };
  if (cache) writeFileSync(cache, JSON.stringify(data));
  return data;
}

/** ASSUMED, not measured: what a probe-like paper would carry once stars, X threads and PwC methods are stored. */
function assumed(p: PaperRow): Partial<TrendInputs> {
  let h = 0;
  for (const ch of p.paper_id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return {
    // SOURCE-PROBE: HF gave a repo for most papers; stars scale loosely with upvotes.
    githubStars: p.upvotes * 6,
    // SOURCE-PROBE: an author thread existed for 2 of 10 papers.
    xLikes: h % 10 < 2 ? 300 + (h % 7) * 400 : 0,
    // SOURCE-PROBE: PwC listed methods for 10 of 10, some linking to recent models.
    newTechniqueCount: h % 10 < 5 ? 1 + (h % 3 === 0 ? 1 : 0) : 0,
  };
}

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

function inputsFor(
  data: Data,
  p: PaperRow,
  dayEnd: number,
  latest: boolean,
  withAssumed: boolean
): TrendInputs {
  const stories = newsStories(
    data.stories
      .filter(
        (s) => s.paper_id === p.paper_id && s.published_at * 1000 <= dayEnd
      )
      .map((s) => ({
        paperId: s.paper_id,
        storyId: s.story_id,
        publishedAt: s.published_at,
        importance: s.importance,
        sourceId: s.source_id,
        url: s.url,
      }))
  );
  const models = data.models.filter(
    (m) =>
      m.paper_id === p.paper_id &&
      m.released_at * 1000 <= dayEnd &&
      m.released_at * 1000 > dayEnd - 14 * DAY
  );
  const fresh =
    latest &&
    p.trending_at !== null &&
    p.trending_at * 1000 > dayEnd - 36 * 3_600_000;
  return {
    listedOn: p.listed_on,
    hfUpvotes: p.upvotes,
    hfTrendingRank: fresh ? p.trending_rank : null,
    storyCount: stories.length,
    storyImportance: Math.max(0, ...stories.map((s) => s.importance)),
    newModelCount: models.length,
    ...(withAssumed ? assumed(p) : {}),
  };
}

const f1 = (n: number) => n.toFixed(2);
const esc = (s: string) => s.replace(/\|/g, "/").slice(0, 70);

interface Row {
  p: PaperRow;
  i: TrendInputs;
  r: TrendResult;
}

function rankDay(
  data: Data,
  dayEnd: number,
  latest: boolean,
  withAssumed: boolean,
  w: TrendWeights
): Row[] {
  return data.papers
    .filter((p) => p.listed_on <= isoDay(dayEnd))
    .map((p) => {
      const i = inputsFor(data, p, dayEnd, latest, withAssumed);
      return { p, i, r: trendScore(i, dayEnd, w) };
    })
    .filter((x) => x.r.score > 0)
    .sort(
      (a, b) =>
        b.r.score - a.r.score || a.p.paper_id.localeCompare(b.p.paper_id)
    );
}

function table(rows: Row[], top = 10): string {
  const head =
    "| # | Paper | Age d | Upv | Stories | Models | Stars | X likes | Tech | Rank | Decay | Terms before decay | Score | Why |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const body = rows.slice(0, top).map(({ p, i, r }, n) => {
    const t = r.terms;
    const terms =
      "upv " +
      f1(t.upvotes) +
      " + story " +
      f1(t.stories + t.importance) +
      " + model " +
      f1(t.models) +
      " + stars " +
      f1(t.stars) +
      " + x " +
      f1(t.x_likes) +
      " + tech " +
      f1(t.techniques) +
      " + rank " +
      f1(t.hf_rank);
    const why = r.reasons.map((x) => x.value + " " + x.kind).join(", ");
    return (
      "| " +
      [
        n + 1,
        esc(p.title) + " (" + p.paper_id + ")",
        r.ageDays.toFixed(1),
        p.upvotes,
        i.storyCount,
        i.newModelCount,
        i.githubStars ?? "-",
        i.xLikes ?? "-",
        i.newTechniqueCount ?? "-",
        i.hfTrendingRank ?? "-",
        f1(r.decay),
        terms,
        "**" + f1(r.score) + "**",
        why,
      ].join(" | ") +
      " |"
    );
  });
  return [head, ...body].join("\n");
}

interface Case {
  name: string;
  a: TrendInputs;
  b: TrendInputs;
  /** Which side must win. */
  expect: "a" | "b";
}

function sanity(
  now: number,
  w: TrendWeights
): { scores: [number, number, boolean][]; cases: Case[]; failed: string[] } {
  const day = (d: number) => isoDay(now - d * DAY);
  const base = { hfUpvotes: 100, githubStars: 500, xLikes: 500 };
  const cases: Case[] = [
    {
      name: "A model released this week and linked beats an equally upvoted paper with no links",
      a: { listedOn: day(2), ...base, newModelCount: 1 },
      b: { listedOn: day(2), ...base },
      expect: "a",
    },
    {
      name: "A new technique linked beats an equally upvoted paper with no links",
      a: { listedOn: day(2), ...base, newTechniqueCount: 1 },
      b: { listedOn: day(2), ...base },
      expect: "a",
    },
    {
      name: "Day-old hype (40 upvotes, 100 stars, 300 likes) loses to a week-old paper 10x as used",
      a: { listedOn: day(1), hfUpvotes: 40, githubStars: 100, xLikes: 300 },
      b: { listedOn: day(7), hfUpvotes: 400, githubStars: 1000, xLikes: 3000 },
      expect: "b",
    },
    {
      name: "Intended: the same day-old paper at Hugging Face trending rank 1 does outrank it, the rank is a live signal",
      a: {
        listedOn: day(1),
        hfUpvotes: 40,
        githubStars: 100,
        xLikes: 300,
        hfTrendingRank: 1,
      },
      b: { listedOn: day(7), hfUpvotes: 400, githubStars: 1000, xLikes: 3000 },
      expect: "a",
    },
  ];
  const failed: string[] = [];
  const scores = cases.map((c): [number, number, boolean] => {
    const a = trendScore(c.a, now, w).score;
    const b = trendScore(c.b, now, w).score;
    const ok = c.expect === "a" ? a > b : b > a;
    if (!ok) failed.push(c.name);
    return [a, b, ok];
  });
  return { scores, cases, failed };
}

function main() {
  const data = load();
  const latestDay =
    data.papers
      .map((p) => p.listed_on)
      .sort()
      .at(-1) ?? "";
  const latestEnd = Date.parse(latestDay + "T23:59:59Z");
  const out: string[] = [];
  out.push("# Unit 2 replay: paper trend score", "");
  out.push(
    "Read-only replay of worker/papers/trend.ts over the remote D1 catalog: " +
      data.papers.length +
      " papers listed in the last " +
      (WINDOW_DAYS + 14) +
      " days, " +
      new Set(data.stories.map((s) => s.paper_id + "/" + s.story_id)).size +
      " paper-story clusters (" +
      newsStories(
        data.stories.map((s) => ({
          paperId: s.paper_id,
          storyId: s.story_id,
          publishedAt: s.published_at,
          importance: s.importance,
          sourceId: s.source_id,
          url: s.url,
        }))
      ).length +
      " with news, blog or social coverage), " +
      data.models.length +
      " paper-model links. Fetched " +
      new Date(data.fetchedAt).toISOString() +
      ". Latest listing day " +
      latestDay +
      ". Nothing was written to D1.",
    ""
  );
  out.push(
    "Bias, stated up front. Upvotes are final values, not the values on the sample day, so old days see engagement their papers had not yet earned. The catalog keeps no history of trending rank, so the rank is used on the latest day only. The catalog holds no stars, X likes or PwC methods yet: the absent tables leave them out, and the assumed tables fill them with made-up values (stars = 6 x upvotes for every paper, an X thread with 300 to 2,700 likes for 2 papers in 10, one or two new techniques for 5 in 10, picked by a hash of the paper id). The assumed values follow the coverage in SOURCE-PROBE.md (a repo for most papers, an author thread for 2 of 10, methods for 10 of 10) and are not measured.",
    ""
  );
  out.push("## Weights", "");
  out.push(
    "DESIGN.md section 7 weights, with one change and one addition:",
    "",
    "- Half-life 3 days became 7 days. With 3 days, a paper 10x as used but a week old scored 1.66 against 3.45 for a day-old one (table below): a 10x count gains only ln 10 = 2.3 in each log term, and a 3-day half-life cuts a week-old paper to 20%. At 7 days it keeps 50%, and the 10x paper wins. The 14-day cut-off stays, so a fortnight-old paper keeps 25%, then drops off the list.",
    "- Added newTechniqueCount, weight 0.8, capped at 3. The goal asks for a rank linked to new techniques, and section 7 only gave models a term. It is optional and absent today. Its weight is lower than a model's 1.2 because PwC lists methods for every paper, so it is a weaker signal.",
    ""
  );
  const sFinal = sanity(latestEnd, TREND_WEIGHTS);
  const sDesign = sanity(latestEnd, DESIGN_WEIGHTS);
  out.push(
    "## Sanity checks",
    "",
    "Each row scores two hand-made papers, A against B, under the final weights and under the first-guess weights.",
    ""
  );
  out.push(
    "| Case | A final | B final | Final | A design | B design | Design |",
    "| --- | --- | --- | --- | --- | --- | --- |"
  );
  sFinal.cases.forEach((c, k) => {
    const [a, b, ok] = sFinal.scores[k];
    const [da, db, dok] = sDesign.scores[k];
    out.push(
      "| " +
        c.name +
        " | " +
        f1(a) +
        " | " +
        f1(b) +
        " | " +
        (ok ? "pass" : "FAIL") +
        " | " +
        f1(da) +
        " | " +
        f1(db) +
        " | " +
        (dok ? "pass" : "FAIL") +
        " |"
    );
  });
  out.push(
    "",
    "First-guess weights fail: " +
      (sDesign.failed.length ? sDesign.failed.join("; ") : "none") +
      ". Final weights fail: " +
      (sFinal.failed.length ? sFinal.failed.join("; ") : "none") +
      ".",
    ""
  );
  if (sFinal.failed.length) process.exitCode = 1;

  out.push("## Top 10 on 7 sample days", "");
  out.push(
    "Score is the sum of the terms before decay times the Decay column. Why is the two largest terms, as the page would show them.",
    ""
  );
  for (const off of SAMPLE_OFFSETS) {
    const end = latestEnd - off * DAY;
    const latest = off === 0;
    const absent = rankDay(data, end, latest, false, TREND_WEIGHTS);
    const withAssumed = rankDay(data, end, latest, true, TREND_WEIGHTS);
    const design = rankDay(data, end, latest, false, DESIGN_WEIGHTS);
    const ids = (rows: Row[]) =>
      new Set(rows.slice(0, 10).map((x) => x.p.paper_id));
    const overlap = [...ids(absent)].filter((x) => ids(design).has(x)).length;
    const shared = [...ids(absent)].filter((x) =>
      ids(withAssumed).has(x)
    ).length;
    out.push(
      "### " +
        isoDay(end) +
        " (" +
        (latest ? "latest day" : off + " days earlier") +
        "), " +
        absent.length +
        " papers in the 14-day window",
      ""
    );
    out.push(
      "Top 10 shares " +
        overlap +
        " papers with the first-guess 3-day half-life and " +
        shared +
        " with the assumed-inputs ranking below.",
      "",
      "Inputs absent (stars, X likes, techniques not stored):",
      "",
      table(absent),
      "",
      "Inputs assumed (see Bias):",
      "",
      table(withAssumed),
      ""
    );
  }
  const text = out.join("\n");
  const dest = arg("--out");
  if (dest) writeFileSync(dest, text);
  else console.log(text);
}

main();
