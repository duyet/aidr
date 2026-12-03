#!/usr/bin/env tsx
/**
 * Offline eval of two scorer-side signals over real published stories:
 * how Jev's quality answer is decoded (#918) and a scorer story `kind`
 * question (#919). Read-only on production D1; Jev calls use
 * ANYROUTER_LOCAL_API_KEY from the repo-root `.env.local` (never printed,
 * never the production key, #656).
 *
 * Usage (from apps/web):
 *   pnpm exec tsx scripts/score-signal-eval.ts fetch --end <ISO> [--days 14] --out <items.json>
 *   pnpm exec tsx scripts/score-signal-eval.ts run --items <items.json> --cache <calls.jsonl>
 *     [--tag <name>] [--no-kind] [--sample N] [--concurrency 4]
 *   pnpm exec tsx scripts/score-signal-eval.ts report --items <items.json> --cache <calls.jsonl>
 *     [--tag <name>] [--repeat-tag <name>] [--no-kind-tag <name>] [--gold <file>]
 *     [--overrides-out <dir>]
 *
 * `fetch` reads every story published in the window plus every gold-set
 * story (`fixtures/rank-kinds/gold.json`). `run` asks Jev the production
 * score questions (plus `kind` unless `--no-kind`) once per story and
 * appends each raw answer to the cache as it lands, so a rerun resumes.
 * `--tag` keeps separate passes apart (a repeat pass measures run-to-run
 * noise). `report` prints the quality histogram per source group under the
 * production argmax decode and the probability-weighted decode, kind
 * precision and recall against the gold set, and writes
 * `rank-replay --overrides` files for each decode.
 */
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requireLlmKey } from "../../../videos/daily-news/scripts/local-llm-key.mjs";
import {
  BUILDER_CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE,
  CORE_CATEGORIES,
} from "../worker/llm";
import { hasReaderEngagement } from "../worker/ranking";
import {
  callSystemOne,
  JEV_SCORE_LEVELS,
  jevScoreQuestions,
  type SystemOneAnswer,
  scoreJudgmentFromJev,
} from "../worker/systemone";
import type { Env } from "../worker/types";
import { cf, D1_DATABASE_ID, d1ResultRows } from "./cf-d1";

const ACCOUNT_ID = "7df185a18b98382c3240fa7ac4a37075";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_GOLD = path.join(here, "fixtures/rank-kinds/gold.json");

/** The #919 proposal: one choice question, at most 10 options. The
 *  definitions follow the gold set's labelling rules. */
export const KIND_QUESTION = {
  type: "choice" as const,
  instructions: "What kind of AI news story is this?",
  criteria: {
    release:
      "a new model, model version or open-weights release from an AI lab",
    drama:
      "a lawsuit, subpoena or regulator probe of a company, a firing, resignation or ouster, a leak, a public feud or accusation, a security incident caused by or hitting AI, a boycott or backlash, a safety rollback",
    breaking:
      "a government action already taken (law passed, order, arrest, appointment, export control, accord signed), a strike on infrastructure, or an outage of a major AI service",
    research: "a paper, study or lab research result",
    product:
      "a product, feature, tool, chip, device or platform launch or update",
    business:
      "funding, deals, acquisitions, earnings, stock and market moves, hiring and layoffs, analyst reports",
    policy:
      "a proposal, hearing, bill, letter, statement or court decision that is not yet a government action",
    other: "anything else, including opinion, tutorials and roundups",
  },
};

interface Item {
  id: string;
  title: string;
  summary: string;
  source_id: string;
  llm_quality: number | null;
  llm_importance: number | null;
  category: string;
}

interface CallRow {
  id: string;
  tag: string;
  kindAsked: boolean;
  answers: Record<string, SystemOneAnswer> | null;
  inputTokens: number;
  upstreamModel: string;
}

interface GoldRow {
  id: string;
  label: string;
  kind: string;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function required(name: string): string {
  const value = arg(name);
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function select(sql: string): Record<string, unknown>[] {
  const rows = d1ResultRows(cf(["d1", "query", D1_DATABASE_ID, "--sql", sql]));
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
}

const COLUMNS =
  "id, title, summary, source_id, llm_quality, llm_importance, category";

function fetchItems(): void {
  process.env.CLOUDFLARE_ACCOUNT_ID ??= ACCOUNT_ID;
  const end = Math.floor(Date.parse(required("--end")) / 1000);
  const days = Number(arg("--days") ?? 14);
  const out = required("--out");
  const byId = new Map<string, Record<string, unknown>>();
  for (let day = days + 3; day > 0; day--) {
    const from = end - day * 86_400;
    for (const row of select(
      `SELECT ${COLUMNS} FROM items WHERE status = 'published' AND published_at >= ${from} AND published_at < ${from + 86_400}`
    )) {
      byId.set(String(row.id), row);
    }
  }
  const gold = loadGold(DEFAULT_GOLD);
  const missing = [...gold.keys()].filter((id) => !byId.has(id));
  for (let i = 0; i < missing.length; i += 100) {
    const ids = missing
      .slice(i, i + 100)
      .map((id) => `'${id.replace(/[^0-9a-f]/g, "")}'`)
      .join(",");
    for (const row of select(
      `SELECT ${COLUMNS} FROM items WHERE id IN (${ids})`
    )) {
      byId.set(String(row.id), row);
    }
  }
  writeFileSync(out, JSON.stringify([...byId.values()]));
  console.error(
    `fetch: ${byId.size} stories (${missing.length} gold rows outside the window)`
  );
}

function loadItems(): Item[] {
  return JSON.parse(readFileSync(required("--items"), "utf-8")) as Item[];
}

function loadCache(file: string): CallRow[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as CallRow);
}

function loadGold(file: string): Map<string, GoldRow> {
  const parsed = JSON.parse(readFileSync(file, "utf-8")) as {
    items: GoldRow[];
  };
  return new Map(parsed.items.map((row) => [row.id, row]));
}

/** A deterministic sample: the n ids with the smallest id hash order. */
function sample(items: Item[], n: number): Item[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id)).slice(0, n);
}

async function run(): Promise<void> {
  const cacheFile = required("--cache");
  const tag = arg("--tag") ?? "main";
  const kindAsked = !process.argv.includes("--no-kind");
  const concurrency = Number(arg("--concurrency") ?? 4);
  let items = loadItems();
  const n = arg("--sample");
  if (n) items = sample(items, Number(n));
  const done = new Set(
    loadCache(cacheFile)
      .filter((r) => r.tag === tag && r.kindAsked === kindAsked && r.answers)
      .map((r) => r.id)
  );
  const todo = items.filter((item) => !done.has(item.id));
  const env = { ANYROUTER_API_KEY: requireLlmKey() } as Env;
  const questions = {
    ...jevScoreQuestions(
      CORE_CATEGORIES,
      BUILDER_CATEGORIES,
      CATEGORY_DEFINITIONS,
      CATEGORY_RULE
    ),
    ...(kindAsked && { kind: KIND_QUESTION }),
  };
  console.error(
    `run: ${todo.length} to score (${done.size} cached), tag ${tag}`
  );
  // A timed-out Jev call can reject the response body nobody reads; under
  // Node that is an unhandled rejection that would end the whole pass.
  process.on("unhandledRejection", (error) => {
    console.error(
      "run: ignored unhandled rejection:",
      String(error).slice(0, 120)
    );
  });
  let next = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < todo.length) {
        const item = todo[next++] as Item;
        // Same state as production scoring (`worker/llm.ts` scoreOneWithSystemOne).
        // A miss (mostly 429 on the eval key) waits and retries, so the
        // pass stays capped instead of recording failures.
        let res = null;
        for (let attempt = 0; attempt < 4 && !res; attempt++) {
          if (attempt > 0) await sleep(20_000 * attempt);
          res = await callSystemOne(
            env,
            {
              i: 0,
              title: item.title,
              summary: item.summary ?? "",
              source: item.source_id,
            },
            questions,
            "score",
            "typesafe/jev",
            60_000
          );
        }
        if (!res) failed++;
        const row: CallRow = {
          id: item.id,
          tag,
          kindAsked,
          answers: res?.answers ?? null,
          inputTokens: res?.inputTokens ?? 0,
          upstreamModel: res?.upstreamModel ?? "",
        };
        appendFileSync(cacheFile, `${JSON.stringify(row)}\n`);
        if (next % 50 === 0)
          console.error(`run: ${next}/${todo.length}, ${failed} failed`);
      }
    })
  );
  console.error(`run: done, ${failed} failed`);
}

// ---- decodes --------------------------------------------------------------

/** Production decode: `scoreJudgmentFromJev` (argmax level for quality). */
function argmaxQuality(
  answers: Record<string, SystemOneAnswer>
): number | null {
  return (
    scoreJudgmentFromJev(answers, CORE_CATEGORIES, BUILDER_CATEGORIES)
      ?.quality ?? null
  );
}

/** Probability-weighted quality level, the decode importance already uses. */
export function expectedQuality(
  answers: Record<string, SystemOneAnswer>
): number | null {
  const a = answers.quality;
  if (!a) return null;
  const probs = a.probabilities;
  const entries: [number, number][] = Array.isArray(probs)
    ? probs.map((p, i) => [i, p as number])
    : probs && typeof probs === "object"
      ? Object.entries(probs).map(([k, p]) => [Number(k), p as number])
      : [];
  let mass = 0;
  let weighted = 0;
  for (const [index, p] of entries) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= JEV_SCORE_LEVELS.length
    )
      continue;
    if (typeof p !== "number" || !Number.isFinite(p) || p <= 0) continue;
    mass += p;
    weighted += index * p;
  }
  return mass > 0
    ? Number((weighted / mass).toFixed(2))
    : argmaxQuality(answers);
}

function importanceOf(answers: Record<string, SystemOneAnswer>): number | null {
  return (
    scoreJudgmentFromJev(answers, CORE_CATEGORIES, BUILDER_CATEGORIES)
      ?.importance ?? null
  );
}

function kindOf(answers: Record<string, SystemOneAnswer>): string {
  const a = answers.kind;
  if (!a) return "";
  if (typeof a.choice === "string") return a.choice;
  const probs = a.probabilities;
  if (probs && typeof probs === "object" && !Array.isArray(probs)) {
    let best = "";
    let bestP = -1;
    for (const [k, p] of Object.entries(probs)) {
      if (typeof p === "number" && p > bestP) {
        best = k;
        bestP = p;
      }
    }
    return best;
  }
  return "";
}

// ---- report ---------------------------------------------------------------

function group(sourceId: string): string {
  if (sourceId === "hn") return "hn";
  if (hasReaderEngagement(sourceId)) return "lobsters";
  return "other";
}

const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN;
const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "-");

function hist(values: number[]): string {
  const h = new Array(10).fill(0);
  for (const v of values) h[Math.min(9, Math.max(0, Math.round(v)))]++;
  return h.join(" ");
}

function latest(
  rows: CallRow[],
  tag: string,
  kindAsked: boolean
): Map<string, Record<string, SystemOneAnswer>> {
  const out = new Map<string, Record<string, SystemOneAnswer>>();
  for (const r of rows) {
    if (r.tag === tag && r.kindAsked === kindAsked && r.answers)
      out.set(r.id, r.answers);
  }
  return out;
}

function report(): void {
  const items = new Map(loadItems().map((i) => [i.id, i]));
  const rows = loadCache(required("--cache"));
  const tag = arg("--tag") ?? "main";
  const main = latest(rows, tag, true);
  const lines: string[] = [];
  const log = (s = "") => lines.push(s);
  const calls = rows.filter((r) => r.tag === tag && r.kindAsked);
  log(
    `## Pass "${tag}": ${main.size} stories answered, ${calls.filter((r) => !r.answers).length} failed attempts (each retried until answered), models ${[...new Set(calls.map((r) => r.upstreamModel).filter(Boolean))].join(", ")}`
  );
  log(
    `mean input tokens ${fmt(mean(calls.filter((r) => r.answers).map((r) => r.inputTokens)), 0)}`
  );

  // Noise: the same stories scored twice.
  const repeatTag = arg("--repeat-tag");
  if (repeatTag) {
    const again = latest(rows, repeatTag, true);
    const ids = [...again.keys()].filter((id) => main.has(id));
    const d = (f: (a: Record<string, SystemOneAnswer>) => number | null) =>
      ids.map((id) =>
        Math.abs((f(main.get(id)!) ?? 0) - (f(again.get(id)!) ?? 0))
      );
    log(`\n## Run-to-run noise (${ids.length} stories scored twice)`);
    log(`| signal | mean abs diff | max | share changed |`);
    log(`|---|---|---|---|`);
    for (const [name, f] of [
      ["importance", importanceOf],
      ["quality argmax", argmaxQuality],
      ["quality expected", expectedQuality],
    ] as const) {
      const diffs = d(f);
      log(
        `| ${name} | ${fmt(mean(diffs))} | ${fmt(Math.max(...diffs))} | ${fmt(diffs.filter((x) => x > 0.005).length / Math.max(1, diffs.length))} |`
      );
    }
    const kindSame = ids.filter(
      (id) => kindOf(main.get(id)!) === kindOf(again.get(id)!)
    ).length;
    log(`| kind | | | ${fmt(1 - kindSame / Math.max(1, ids.length))} |`);
  }

  // Perturbation: the same stories without the kind question.
  const noKindTag = arg("--no-kind-tag");
  if (noKindTag) {
    const without = latest(rows, noKindTag, false);
    const ids = [...without.keys()].filter((id) => main.has(id));
    const d = (f: (a: Record<string, SystemOneAnswer>) => number | null) =>
      mean(
        ids.map((id) =>
          Math.abs((f(main.get(id)!) ?? 0) - (f(without.get(id)!) ?? 0))
        )
      );
    const cat = (a: Record<string, SystemOneAnswer>) =>
      scoreJudgmentFromJev(a, CORE_CATEGORIES, BUILDER_CATEGORIES)?.category ??
      "";
    log(
      `\n## Adding the kind question (${ids.length} stories, with vs without)`
    );
    log(
      `importance mean abs diff ${fmt(d(importanceOf))}, quality argmax ${fmt(d(argmaxQuality))}, quality expected ${fmt(d(expectedQuality))}, category changed ${ids.filter((id) => cat(main.get(id)!) !== cat(without.get(id)!)).length}`
    );
    const tok = (t: string, k: boolean) =>
      mean(
        rows
          .filter(
            (r) =>
              r.tag === t &&
              r.kindAsked === k &&
              r.answers &&
              ids.includes(r.id)
          )
          .map((r) => r.inputTokens)
      );
    log(
      `input tokens ${fmt(tok(noKindTag, false), 0)} without, ${fmt(tok(tag, true), 0)} with`
    );
  }

  // Quality by source group.
  log(`\n## Quality by source group (histogram of levels 0..9)`);
  log(
    `| group | n | stored q0 | fresh argmax q0 | argmax mean | expected mean | stored hist | argmax hist | expected hist |`
  );
  log(`|---|---|---|---|---|---|---|---|---|`);
  for (const g of ["hn", "lobsters", "other"]) {
    const ids = [...main.keys()].filter(
      (id) => items.has(id) && group(items.get(id)!.source_id) === g
    );
    const stored = ids.map((id) => Number(items.get(id)!.llm_quality ?? 0));
    const am = ids.map((id) => argmaxQuality(main.get(id)!) ?? 0);
    const ex = ids.map((id) => expectedQuality(main.get(id)!) ?? 0);
    const share0 = (xs: number[]) =>
      fmt(xs.filter((x) => x === 0).length / Math.max(1, xs.length));
    log(
      `| ${g} | ${ids.length} | ${share0(stored)} | ${share0(am)} | ${fmt(mean(am))} | ${fmt(mean(ex))} | ${hist(stored)} | ${hist(am)} | ${hist(ex)} |`
    );
  }
  const both = [...main.keys()].filter((id) => items.has(id));
  const agree = both.filter(
    (id) =>
      (argmaxQuality(main.get(id)!) ?? -1) ===
      Number(items.get(id)!.llm_quality)
  ).length;
  const impDiff = mean(
    both.map((id) =>
      Math.abs(
        (importanceOf(main.get(id)!) ?? 0) -
          Number(items.get(id)!.llm_importance ?? 0)
      )
    )
  );
  log(
    `\nDrift against the stored scores: fresh argmax quality equals stored on ${agree} of ${both.length}; importance mean abs diff ${fmt(impDiff)}.`
  );
  const factor = (q: number) => 0.6 + 0.4 * (q / 10);
  const ratio = (ids: string[]) =>
    mean(
      ids.map(
        (id) =>
          factor(expectedQuality(main.get(id)!) ?? 0) /
          factor(argmaxQuality(main.get(id)!) ?? 0)
      )
    );
  for (const g of ["hn", "lobsters", "other"]) {
    const ids = both.filter((id) => group(items.get(id)!.source_id) === g);
    log(
      `${g}: mean quality-factor ratio expected/argmax ${fmt(ratio(ids), 3)}`
    );
  }

  // Kind against the gold set.
  const gold = loadGold(arg("--gold") ?? DEFAULT_GOLD);
  const labelled = [...gold.values()].filter(
    (g) => main.has(g.id) && kindOf(main.get(g.id)!)
  );
  log(
    `\n## Kind against the gold set (${labelled.length} of ${gold.size} gold stories answered)`
  );
  log(`| kind | predicted | correct | precision | gold | recall |`);
  log(`|---|---|---|---|---|---|`);
  const isGold = (g: GoldRow, k: string) =>
    k === "drama" || k === "breaking"
      ? g.label === "rise" && g.kind === k
      : false;
  for (const k of ["drama", "breaking"]) {
    const predicted = labelled.filter((g) => kindOf(main.get(g.id)!) === k);
    const correct = predicted.filter((g) => isGold(g, k));
    const goldN = labelled.filter((g) => isGold(g, k)).length;
    log(
      `| ${k} | ${predicted.length} | ${correct.length} | ${fmt(correct.length / Math.max(1, predicted.length))} | ${goldN} | ${fmt(correct.length / Math.max(1, goldN))} |`
    );
  }
  const confusion = new Map<string, number>();
  for (const g of labelled) {
    const k = kindOf(main.get(g.id)!);
    if (k !== "drama" && k !== "breaking") continue;
    if (isGold(g, k)) continue;
    const key = `${k} <- gold ${g.label}/${g.kind}`;
    confusion.set(key, (confusion.get(key) ?? 0) + 1);
  }
  log(
    `\nFalse positives by gold label: ${
      [...confusion]
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k} ${n}`)
        .join("; ") || "none"
    }`
  );
  const dist = new Map<string, number>();
  for (const a of main.values())
    dist.set(kindOf(a), (dist.get(kindOf(a)) ?? 0) + 1);
  log(
    `Kind spread over all ${main.size} answered stories: ${[...dist]
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k || "(none)"} ${n}`)
      .join(", ")}`
  );

  const outDir = arg("--overrides-out");
  if (outDir) {
    const write = (
      name: string,
      f: (a: Record<string, SystemOneAnswer>) => object
    ) =>
      writeFileSync(
        path.join(outDir, name),
        JSON.stringify(
          Object.fromEntries([...main].map(([id, a]) => [id, f(a)]))
        )
      );
    const base = (a: Record<string, SystemOneAnswer>) => ({
      importance: importanceOf(a) ?? undefined,
      kind: kindOf(a),
    });
    write("overrides-argmax.json", (a) => ({
      ...base(a),
      quality: argmaxQuality(a) ?? undefined,
    }));
    write("overrides-expected.json", (a) => ({
      ...base(a),
      quality: expectedQuality(a) ?? undefined,
    }));
    log(
      `\nWrote overrides-argmax.json and overrides-expected.json to ${outDir}`
    );
  }
  console.log(lines.join("\n"));
}

const command = process.argv[2];
if (command === "fetch") fetchItems();
else if (command === "run") {
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
} else if (command === "report") report();
else {
  console.error("usage: score-signal-eval.ts fetch|run|report ...");
  process.exit(1);
}
