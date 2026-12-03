#!/usr/bin/env tsx
/**
 * Importance calibration eval: scores a fixed set of published stories
 * (`scripts/fixtures/importance-eval.json`) through the real Jev and chat
 * scoring code and compares each path against a hand-assigned expected band.
 *
 * Usage (from apps/web):
 *   pnpm exec tsx scripts/importance-eval.ts --out <file.json> [--paths decision,jev,chat] [--limit N]
 *     [--rubric <rubric.json>] [--fixture <items.json>] [--concurrency 5]
 *   pnpm exec tsx scripts/importance-eval.ts --compare <before.json> <after.json>
 *
 * `--rubric` swaps the importance bands Jev reads for `{ "rubric": "..." }`
 * (a candidate `IMPORTANCE_RUBRIC`), so a band change is measured before
 * `worker/importance-rubric.ts` is edited. It applies to the System One
 * paths only. `--fixture` scores other item lists in the same shape (comma
 * separated; `importance-eval-832.json` holds the #813 negatives and two
 * #832 positives, kept apart so `quality-bench` keeps its baseline); rows
 * without `expectedBand` (a sample of real stories) count toward the score
 * spread but not toward band agreement.
 *
 * One System One call per item per path (`decision` is `anyrouter/decision`,
 * `jev` is `typesafe/jev`) plus one chat call per 10 items. Reads
 * ANYROUTER_LOCAL_API_KEY from the repo-root `.env.local`; never prints it.
 * Expected bands were written before any model run and are the reference,
 * not the old production scores (the chat era scored almost everything 6-9).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requireLlmKey } from "../../../videos/daily-news/scripts/local-llm-key.mjs";
import {
  BUILDER_CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE,
  CORE_CATEGORIES,
} from "../worker/llm/categories";
import { completeJson } from "../worker/llm/complete-json";
import {
  type ScoreInput,
  sanitizeScoreResults,
  scoreBatchPrompt,
} from "../worker/llm/score";
import {
  callSystemOne,
  jevScoreQuestions,
  type SystemOneAnswer,
  scoreJudgmentFromJev,
  servedByJev,
} from "../worker/systemone";
import type { Env } from "../worker/types";

interface FixtureItem {
  id: string;
  source: string;
  title: string;
  summary: string;
  publishedImportance: number;
  scoredOn: string;
  expectedBand?: [number, number];
}

interface EvalRow {
  id: string;
  title: string;
  expectedBand?: [number, number];
  publishedImportance: number;
  jev: number | null;
  jevRaw: SystemOneAnswer | null;
  decision?: number | null;
  chat: number | null;
}

const here = path.dirname(fileURLToPath(import.meta.url));

function readEnv(): Env {
  const key = requireLlmKey();
  // Same chat chain as production (`wrangler.toml` [vars]).
  const toml = readFileSync(path.join(here, "../wrangler.toml"), "utf-8");
  const model = /^ANYROUTER_MODEL\s*=\s*"([^"]+)"/m.exec(toml)?.[1];
  return { ANYROUTER_API_KEY: key, ANYROUTER_MODEL: model } as Env;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function mapLimit<T, R>(
  xs: T[],
  limit: number,
  fn: (x: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < xs.length) {
        const i = next++;
        out[i] = await fn(xs[i] as T);
      }
    })
  );
  return out;
}

function toInput(item: FixtureItem, i: number): ScoreInput {
  return { i, title: item.title, summary: item.summary, source: item.source };
}

async function scoreSystemOne(
  env: Env,
  items: FixtureItem[],
  model: string,
  rubric?: string
) {
  const questions = jevScoreQuestions(
    CORE_CATEGORIES,
    BUILDER_CATEGORIES,
    CATEGORY_DEFINITIONS,
    CATEGORY_RULE
  );
  if (rubric) {
    questions.importance = {
      ...questions.importance,
      instructions: `How important is this to someone who follows AI news? ${rubric}`,
    };
  }
  return mapLimit(items, Number(arg("--concurrency") ?? 5), async (item) => {
    // A miss (mostly 429 on the eval key) waits and retries.
    let res = null;
    for (let attempt = 0; attempt < 4 && !res; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, 20_000 * attempt));
      }
      res = await callSystemOne(
        env,
        toInput(item, 0),
        questions,
        "score",
        model
      );
    }
    if (!res) return { score: null, raw: null };
    // Same guard as production: a router answer from a non-Jev decider is a miss.
    if (model !== "typesafe/jev" && !servedByJev(res)) {
      return { score: null, raw: null };
    }
    const judgment = scoreJudgmentFromJev(
      res.answers,
      CORE_CATEGORIES,
      BUILDER_CATEGORIES
    );
    return {
      score: judgment?.importance ?? null,
      raw: res.answers.importance ?? null,
    };
  });
}

async function scoreChat(env: Env, items: FixtureItem[]) {
  const out: (number | null)[] = items.map(() => null);
  for (let start = 0; start < items.length; start += 10) {
    const batch = items
      .slice(start, start + 10)
      .map((item, k) => toInput(item, start + k));
    try {
      const raw = await completeJson(
        env,
        [{ role: "user", content: scoreBatchPrompt(batch) }],
        { task: "score", maxSliceMs: 70_000 }
      );
      const parsed = JSON.parse(raw);
      const rows = Array.isArray(parsed) ? parsed : parsed.results;
      for (const row of sanitizeScoreResults(rows, batch, 0)) {
        out[row.i] = row.importance;
      }
    } catch (error) {
      console.error("chat batch failed:", (error as Error).message);
    }
  }
  return out;
}

function inBand(
  score: number | null,
  band: [number, number] | undefined
): boolean {
  if (score === null || !band) return false;
  // Round so an expected value of 6.6 counts as a 7.
  return Math.round(score) >= band[0] && Math.round(score) <= band[1];
}

/** Distance from the expected band (0 inside it). */
function bandError(score: number, [lo, hi]: [number, number]): number {
  return score < lo ? lo - score : score > hi ? score - hi : 0;
}

/** A labelled row whose whole band sits below 7: a story the scorer must
 *  not lift to the trending threshold (the #813 negatives). */
function isNegative(row: EvalRow): boolean {
  return row.expectedBand !== undefined && row.expectedBand[1] < 7;
}

function summarize(label: string, scores: (number | null)[], rows: EvalRow[]) {
  const vals = scores.filter((s): s is number => s !== null);
  const hist = new Array(11).fill(0);
  for (const v of vals) hist[Math.round(v)]++;
  const labelled = rows.filter((r) => r.expectedBand).length;
  const hits = rows.filter((r, i) => inBand(scores[i] ?? null, r.expectedBand));
  const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
  const errs = rows.flatMap((r, i) => {
    const s = scores[i];
    return s === null || s === undefined || !r.expectedBand
      ? []
      : [bandError(s, r.expectedBand)];
  });
  const mae = errs.length
    ? Number((errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(2))
    : null;
  return {
    label,
    n: vals.length,
    avg: Number(avg.toFixed(2)),
    low: vals.filter((v) => Math.round(v) <= 3).length,
    high: vals.filter((v) => Math.round(v) >= 7).length,
    // Unrounded, as the rollout trigger reads llm_importance >= 7.
    p7: Number(
      (
        (100 * vals.filter((v) => v >= 7).length) /
        Math.max(1, vals.length)
      ).toFixed(1)
    ),
    top: vals.filter((v) => Math.round(v) >= 9).length,
    bandAgreement: `${hits.length}/${labelled}`,
    negativesAt7: rows.filter((r, i) => isNegative(r) && (scores[i] ?? 0) >= 7)
      .length,
    mae,
    hist: hist.join(" "),
  };
}

function report(rows: EvalRow[], tag: string) {
  return [
    summarize(
      `${tag} published`,
      rows.map((r) => r.publishedImportance),
      rows
    ),
    summarize(
      `${tag} decision`,
      rows.map((r) => r.decision ?? null),
      rows
    ),
    summarize(
      `${tag} jev`,
      rows.map((r) => r.jev),
      rows
    ),
    summarize(
      `${tag} chat`,
      rows.map((r) => r.chat),
      rows
    ),
  ];
}

async function run() {
  const fixtureFiles = (
    arg("--fixture") ?? path.join(here, "fixtures/importance-eval.json")
  ).split(",");
  const fixture = fixtureFiles.flatMap(
    (file) => JSON.parse(readFileSync(file, "utf-8")) as FixtureItem[]
  );
  const rubricFile = arg("--rubric");
  const rubric = rubricFile
    ? (JSON.parse(readFileSync(rubricFile, "utf-8")) as { rubric: string })
        .rubric
    : undefined;
  const limit = Number(arg("--limit") ?? fixture.length);
  const items = fixture.slice(0, limit);
  const paths = (arg("--paths") ?? "jev,chat").split(",");
  const out = arg("--out");
  if (!out) throw new Error("--out <file.json> is required");
  const env = readEnv();
  // A timed-out Jev call can reject the response body nobody reads; under
  // Node that is an unhandled rejection that would end the whole run.
  process.on("unhandledRejection", (error) => {
    console.error("ignored unhandled rejection:", String(error).slice(0, 120));
  });

  const skip = items.map(() => ({ score: null, raw: null }));
  const decision = paths.includes("decision")
    ? await scoreSystemOne(env, items, "anyrouter/decision", rubric)
    : skip;
  const jev = paths.includes("jev")
    ? await scoreSystemOne(env, items, "typesafe/jev", rubric)
    : skip;
  const chat = paths.includes("chat")
    ? await scoreChat(env, items)
    : items.map(() => null);
  const rows: EvalRow[] = items.map((item, i) => ({
    id: item.id,
    title: item.title,
    expectedBand: item.expectedBand,
    publishedImportance: item.publishedImportance,
    jev: jev[i]?.score ?? null,
    jevRaw: jev[i]?.raw ?? null,
    decision: decision[i]?.score ?? null,
    chat: chat[i] ?? null,
  }));
  writeFileSync(out, JSON.stringify(rows, null, 2));
  console.table(report(rows, "run"));
}

function compare(beforeFile: string, afterFile: string) {
  const before = JSON.parse(readFileSync(beforeFile, "utf-8")) as EvalRow[];
  const after = JSON.parse(readFileSync(afterFile, "utf-8")) as EvalRow[];
  console.table([...report(before, "before"), ...report(after, "after")]);
  const byId = new Map(after.map((r) => [r.id, r]));
  console.table(
    before.map((b) => {
      const a = byId.get(b.id);
      return {
        title: b.title.slice(0, 60),
        band: b.expectedBand?.join("-") ?? "",
        pub: b.publishedImportance,
        jevBefore: b.jev,
        jevAfter: a?.jev ?? null,
        chatBefore: b.chat,
        chatAfter: a?.chat ?? null,
      };
    })
  );
}

const cmp = process.argv.indexOf("--compare");
if (cmp >= 0) {
  compare(process.argv[cmp + 1] ?? "", process.argv[cmp + 2] ?? "");
} else {
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
