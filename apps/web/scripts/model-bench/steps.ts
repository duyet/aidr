/**
 * One adapter per pipeline LLM step. Each runs a single model (no fallback
 * chain) through the step's real prompt builder and parser from worker/,
 * then scores the output against the dataset's reference label.
 *
 * A `Unit` is one production-shaped call (a score batch of 5, a translate
 * batch of 3, one review, one TL;DR edition, ...). Latency and error rates
 * are per unit; quality metrics are per case.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { clusterSimilar } from "../../worker/cluster-llm";
import {
  EN_SUMMARY_BATCH_SIZE,
  enSummaryIssues,
} from "../../worker/en-summary";
import { callExplain, type ExplainPair } from "../../worker/explain/step";
import { RELEVANCE_THRESHOLD } from "../../worker/ingest/context";
import { resetUnavailableModels } from "../../worker/llm/breaker";
import { callAnyrouter } from "../../worker/llm/call";
import {
  BUILDER_CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE,
  CORE_CATEGORIES,
} from "../../worker/llm/categories";
import { parseJson } from "../../worker/llm/json";
import {
  SCORE_BATCH_SIZE,
  type ScoreResult,
  sanitizeScoreResults,
  scoreBatchPrompt,
} from "../../worker/llm/score";
import { SCORE_SLICE_MAX_MS } from "../../worker/llm/timeouts";
import { generateTldr } from "../../worker/llm/tldr";
import {
  EN_SUMMARY_TIMEOUT_MS,
  sentSource,
  summarizeEnglishBatch,
  TRANSLATE_BATCH_SIZE,
  translateItems,
} from "../../worker/llm/translate";
import {
  callSystemOne,
  jevScoreQuestions,
  scoreJudgmentFromJev,
  servedByJev,
} from "../../worker/systemone";
import {
  buildTopicMappingPrompt,
  parseTopicMappingResponse,
} from "../../worker/topics";
import {
  type KnowledgeRule,
  loadActiveRules,
} from "../../worker/translation-knowledge";
import {
  buildEnglishCandidatePrompt,
  detectHardSemanticFailures,
  ENGLISH_TRANSLATION_SYSTEM_PROMPT,
  parseRepairCandidate,
  QA_MAX_JSON_CHARS,
  requestReview,
  reviewPasses,
  type TranslationPair,
  type TranslationText,
} from "../../worker/translation-qa";
import { QA_REVIEW_TIMEOUT_MS } from "../../worker/translation-review";
import {
  extractProtectedTerms,
  missingProtectedTerms,
} from "../../worker/translation-terms";
import type { Env } from "../../worker/types";
import { benchEnv, contentWords, type ModelVar, stubDb } from "../bench-env";
import { autoChecks as digestAutoChecks } from "../review/digest";
import { autoChecks as viAutoChecks } from "../review/vi";
import { benchDir } from "./build";
import {
  judgesFor,
  judgeTag,
  RUBRICS,
  type RubricKind,
  rubricJudge,
} from "./judge";
import { draftRepairStep } from "./steps-repair";
import { REVIEW_QUEUE_STEPS, reviewQueueDataset } from "./steps-review-queue";
import { ruleExtractionStep } from "./steps-rules";

/** Per-case outcome: `valid` = schema-valid output for this case;
 *  `metrics` feed the step aggregates (null = not applicable). */
export interface CaseResult {
  id: string;
  valid: boolean;
  metrics: Record<string, number | null>;
  output?: unknown;
}

export interface StepContext {
  model: string;
  /** Fixed judge for back-translation; never the candidate model. */
  judge: string;
}

export interface StepDef {
  /** Env var whose chain this step reads in production. */
  envVar: ModelVar;
  /** What "quality" means for the recommendation, in report words. */
  primary: string;
  /** Concrete chat ids only (no aliases/presets) in production. */
  concreteOnly?: boolean;
  /** Scored by the blind rubric judge (judge.ts); the run reports its coverage. */
  judged?: boolean;
  /** System One endpoint, not /chat/completions. */
  systemOne?: boolean;
  units: (cases: Case[]) => Case[][];
  run: (env: Env, unit: Case[], ctx: StepContext) => Promise<CaseResult[]>;
  /** Aggregate 0..1 quality from per-case metrics. */
  quality: (results: CaseResult[]) => number | null;
}

export type Case = any;

export function loadCases(step: string): Case[] {
  const file = path.join(benchDir, `${datasetOf(step)}.json`);
  return (JSON.parse(readFileSync(file, "utf-8")) as { cases: Case[] }).cases;
}

export function datasetOf(step: string): string {
  if (step === "jev" || step === "decision") return "score";
  // Card summary and explain run on the translate set's stories.
  if (step === "en-summary" || step === "explain") return "translate-en-vi";
  return reviewQueueDataset(step) ?? step;
}

const chunk = <T>(xs: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) =>
    xs.slice(i * n, i * n + n)
  );
const one = (cases: Case[]) => cases.map((c) => [c]);
/** Explain's production call gets the remaining step budget; the bench gives
 *  each call the same fixed budget. */
const EXPLAIN_BENCH_TIMEOUT_MS = 120_000;

export const mean = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

function ranks(xs: number[]): number[] {
  const order = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
}

export function spearman(a: number[], b: number[]): number | null {
  if (a.length < 3) return null;
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra) ?? 0;
  const mb = mean(rb) ?? 0;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : null;
}

function scoreCaseResult(c: Case, row: ScoreResult | undefined): CaseResult {
  if (!row) return { id: c.id, valid: false, metrics: {} };
  const band = c.gold?.importanceBand as [number, number] | undefined;
  const cur = new Set<string>(c.current?.tags ?? []);
  const inter = row.tags.filter((t) => cur.has(t)).length;
  const union = new Set([...row.tags, ...cur]).size;
  return {
    id: c.id,
    valid: row.category !== "",
    metrics: {
      importance: row.importance,
      bandMid: band ? (band[0] + band[1]) / 2 : null,
      bandHit: band
        ? Number(row.importance >= band[0] && row.importance <= band[1])
        : null,
      relevanceAgree: Number(
        row.relevance >= RELEVANCE_THRESHOLD === Boolean(c.silver?.relevant)
      ),
      categoryAgree: c.silver?.category
        ? Number(row.category === c.silver.category)
        : null,
      tagJaccard: union ? inter / union : null,
    },
    output: {
      relevance: row.relevance,
      importance: row.importance,
      quality: row.quality,
      category: row.category,
      tags: row.tags,
    },
  };
}

function scoreQuality(results: CaseResult[]): number | null {
  const hit = mean(results.map((r) => r.metrics.bandHit));
  const rel = mean(results.map((r) => r.metrics.relevanceAgree));
  if (hit === null) return 0;
  // Unanswered items count against the model: skipping is not accuracy.
  const answered = results.filter((r) => r.valid).length;
  return (0.7 * hit + 0.3 * (rel ?? 0)) * (answered / results.length);
}

const scoreStep: StepDef = {
  envVar: "ANYROUTER_MODEL",
  primary: "importance band hit (gold) + relevance agreement",
  units: (cases) => chunk(cases, SCORE_BATCH_SIZE),
  async run(env, unit, { model }) {
    const batch = unit.map((c, i) => ({
      i,
      title: c.title,
      summary: c.summary,
      source: c.source,
    }));
    const { content, tokens } = await callAnyrouter(
      env,
      [{ role: "user", content: scoreBatchPrompt(batch) }],
      {
        json: true,
        task: "score",
        modelSpec: model,
        maxSliceMs: SCORE_SLICE_MAX_MS,
      }
    );
    const parsed = parseJson<{ results?: unknown } | unknown[]>(content);
    const rows = sanitizeScoreResults(
      Array.isArray(parsed) ? parsed : parsed.results,
      batch,
      Math.ceil(tokens / batch.length)
    );
    return unit.map((c, i) =>
      scoreCaseResult(
        c,
        rows.find((r) => r.i === i)
      )
    );
  },
  quality: scoreQuality,
};

const JEV_QUESTIONS = jevScoreQuestions(
  CORE_CATEGORIES,
  BUILDER_CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE
);

/** One System One score call, as `scoreOneWithSystemOne` makes it. With
 *  `requireJev`, an answer not served by Jev is a miss, as prod treats any
 *  hop other than the configured Jev id (GLiNER has no score scale). */
function systemOneStep(envVar: ModelVar, requireJev: boolean): StepDef {
  return {
    envVar,
    primary: "importance band hit (gold) + relevance agreement",
    systemOne: true,
    units: one,
    async run(env, [c], { model }) {
      const jev = await callSystemOne(
        env,
        { i: 0, title: c.title, summary: c.summary, source: c.source },
        JEV_QUESTIONS,
        "score",
        model
      );
      if (!jev) return [{ id: c.id, valid: false, metrics: {} }];
      const judgment = scoreJudgmentFromJev(
        jev.answers,
        CORE_CATEGORIES,
        BUILDER_CATEGORIES
      );
      const [row] = judgment
        ? sanitizeScoreResults([{ i: 0, ...judgment }], [{ i: 0, ...c }], 0)
        : [];
      const served = servedByJev(jev);
      const result = scoreCaseResult(
        c,
        requireJev && !served ? undefined : row
      );
      result.metrics.servedByJev = Number(served);
      result.output = {
        ...(result.output as object),
        upstream: jev.upstreamModel,
      };
      return [result];
    },
    quality: scoreQuality,
  };
}

async function rulesFor(env: Env) {
  return loadActiveRules(env);
}

/** The VI rows of a translate or explain output, through the review/vi.ts
 *  deterministic checks: issue count per rubric row. */
function viIssues(
  rules: KnowledgeRule[],
  id: string,
  source: TranslationText,
  vi: TranslationText
): Record<string, number> {
  const auto = viAutoChecks({
    items: [
      {
        id,
        enTitle: source.title,
        enSummary: source.summary || null,
        viTitle: vi.title,
        viSummary: vi.summary || null,
      },
    ],
    bullets: [],
    rules,
  });
  return Object.fromEntries(
    Object.entries(auto).map(([row, issues]) => [row, issues.length])
  );
}

/** Judged criteria as metrics: `j_<criterion>` is the panel mean, and
 *  `jA` / `jO` each judge's mean over criteria. Nulls when no judge answered,
 *  so a judge outage shows as low judge coverage, never as a bad candidate. */
async function judged(
  env: Env,
  model: string,
  kind: RubricKind,
  source: unknown,
  output: unknown
): Promise<{ metrics: Record<string, number | null>; worst?: string }> {
  const criteria = Object.keys(RUBRICS[kind]);
  const panel = await Promise.all(
    judgesFor(model).map(async (judge) => {
      const ask = () => rubricJudge(env, judge, kind, source, output);
      // One retry after a pause: a judge 503 or 429 says nothing about the
      // candidate.
      const r = await ask()
        .catch(async () => {
          await new Promise((done) => setTimeout(done, 15_000));
          resetUnavailableModels();
          return ask();
        })
        .catch(() => null);
      return { tag: judgeTag(judge), r };
    })
  );
  const answered = panel.filter((p) => p.r !== null);
  const metrics: Record<string, number | null> = {
    judgeOk: Number(answered.length > 0),
  };
  for (const c of criteria)
    metrics[`j_${c}`] = mean(answered.map((p) => p.r?.scores[c]));
  for (const p of panel)
    metrics[p.tag] = p.r ? mean(criteria.map((c) => p.r?.scores[c])) : null;
  return {
    metrics,
    worst: answered.map((p) => `${p.tag}: ${p.r?.worst}`).join(" | "),
  };
}

const weighted = (
  r: CaseResult[],
  parts: [number, string][]
): number | null => {
  const valid = r.filter((x) => x.valid).length / Math.max(1, r.length);
  const means = parts.map(
    ([w, k]) => [w, mean(r.map((x) => x.metrics[k]))] as const
  );
  // A metric no case measured (judge down) makes quality unknown, not 0.
  if (means.some(([, m]) => m === null)) return null;
  return valid * means.reduce((a, [w, m]) => a + w * (m as number), 0);
};

const translateEnVi: StepDef = {
  envVar: "ANYROUTER_TRANSLATE_MODEL",
  primary:
    "blind judge (natural 0.3, faithful 0.3, terms 0.15) + review/vi.ts checks clean 0.15 + term keep 0.1",
  judged: true,
  units: (cases) => chunk(cases, TRANSLATE_BATCH_SIZE),
  async run(env, unit, { model }) {
    const out = await translateItems(
      env,
      unit.map((c, i) => ({
        i,
        title: c.title,
        summary: c.summary,
        ...(c.summaryEn ? { enSummary: c.summaryEn } : {}),
      }))
    );
    const rules = await rulesFor(env);
    const results: CaseResult[] = [];
    for (const [i, c] of unit.entries()) {
      const row = out.find((r) => r.i === i);
      // The text the translator was asked to render (the card summary when
      // there is one), so checks and judge see what the model saw.
      const source = { title: c.title, summary: c.summaryEn || c.summary };
      if (!row?.title) {
        results.push({ id: c.id, valid: false, metrics: {} });
        continue;
      }
      const candidate: TranslationText = {
        title: row.title,
        summary: row.summary,
      };
      const all = extractProtectedTerms(source);
      const miss = missingProtectedTerms(source, candidate);
      const total = all.names.length + all.jargon.length;
      const missing = miss.names.length + miss.jargon.length;
      const issues = viIssues(rules, c.id, source, candidate);
      const issueCount = Object.values(issues).reduce((a, b) => a + b, 0);
      const j = await judged(env, model, "vi", source, candidate);
      results.push({
        id: c.id,
        valid: Boolean(row.summary) || !source.summary,
        metrics: {
          termKeep: total ? 1 - missing / total : 1,
          checksClean: Number(issueCount === 0),
          lengthIssue: Number((issues.vi_length ?? 0) > 0),
          summaryChars: row.summary.length || null,
          ...j.metrics,
        },
        output: {
          ...candidate,
          missingTerms: [...miss.names, ...miss.jargon],
          issues,
          worst: j.worst,
        },
      });
    }
    return results;
  },
  quality: (r) =>
    weighted(r, [
      [0.3, "j_natural"],
      [0.3, "j_faithful"],
      [0.15, "j_terms"],
      [0.15, "checksClean"],
      [0.1, "termKeep"],
    ]),
};

/** First-pass English card summary (the prompt alone, before the pipeline's
 *  repair), checked by `enSummaryIssues`, then the blind judge. */
const enSummaryStep: StepDef = {
  envVar: "ANYROUTER_TRANSLATE_MODEL",
  primary:
    "first-pass gate clean 0.3 + blind judge (grounded 0.3, informative 0.25, clear 0.15)",
  judged: true,
  units: (cases) => chunk(cases, EN_SUMMARY_BATCH_SIZE),
  async run(env, unit, { model }) {
    const batch = unit.map((c, i) => ({
      i,
      title: c.title,
      summary:
        sentSource({ i, title: c.title, summary: c.summary }, false).summary ??
        "",
    }));
    const first = await summarizeEnglishBatch(
      env,
      batch,
      EN_SUMMARY_TIMEOUT_MS
    );
    const results: CaseResult[] = [];
    for (const [i, c] of unit.entries()) {
      const answer = first.answers.find((a) => a.i === i);
      if (!answer) {
        results.push({ id: c.id, valid: false, metrics: {} });
        continue;
      }
      const issues = answer.summary
        ? enSummaryIssues(batch[i].summary, answer.summary, c.title)
        : [];
      const j = await judged(
        env,
        model,
        "en-summary",
        { title: c.title, text: batch[i].summary },
        { summary: answer.summary }
      );
      results.push({
        id: c.id,
        valid: true,
        metrics: {
          gateClean: Number(issues.length === 0),
          overLength: Number(issues.some((x) => /characters/.test(x))),
          declined: Number(!answer.summary),
          summaryChars: answer.summary.length || null,
          ...j.metrics,
        },
        output: { summary: answer.summary, issues, worst: j.worst },
      });
    }
    return results;
  },
  quality: (r) =>
    weighted(r, [
      [0.3, "gateClean"],
      [0.3, "j_grounded"],
      [0.25, "j_informative"],
      [0.15, "j_clear"],
    ]),
};

/** Explain (ALGORITHM.md §10f) in both languages from the card text. */
const explainStep: StepDef = {
  envVar: "ANYROUTER_TLDR_MODEL",
  primary:
    "parser accepts 0.3 + blind judge (grounded 0.3, plain 0.2, language 0.2), EN and VI",
  judged: true,
  units: one,
  async run(env, [c], { model }) {
    const en = { title: c.title, summary: c.summaryEn || c.summary };
    const vi = { title: c.reference.title, summary: c.reference.summary };
    const results: CaseResult[] = [];
    for (const lang of ["en", "vi"] as const) {
      const story = lang === "en" ? en : vi;
      const call = await callExplain(
        env,
        {
          itemId: c.id,
          lang,
          title: story.title,
          summary: story.summary,
          ...(lang === "vi" ? { reference: en } : {}),
          inputHash: "bench",
        } as ExplainPair,
        EXPLAIN_BENCH_TIMEOUT_MS
      );
      const id = `${c.id}:${lang}`;
      if (call.kind === "failed") {
        results.push({ id, valid: false, metrics: {} });
        continue;
      }
      if (call.kind === "rejected") {
        results.push({
          id,
          valid: true,
          metrics: { accepted: 0, judgeOk: null },
          output: { reject: call.reason },
        });
        continue;
      }
      const j = await judged(env, model, "explain", story, call.value);
      results.push({
        id,
        valid: true,
        metrics: { accepted: 1, ...j.metrics },
        output: { ...call.value, worst: j.worst },
      });
    }
    return results;
  },
  quality: (r) =>
    weighted(r, [
      [0.3, "accepted"],
      [0.3, "j_grounded"],
      [0.2, "j_plain"],
      [0.2, "j_language"],
    ]),
};

const translateViEn: StepDef = {
  envVar: "ANYROUTER_ENGLISH_TRANSLATE_MODEL",
  primary: "name keep + content recall vs stored EN (silver)",
  concreteOnly: true,
  units: one,
  async run(env, [c], { model }) {
    const text = { title: c.title, summary: c.summary };
    const pair: TranslationPair = {
      source: text,
      candidate: text,
      sourceLang: "vi",
      targetLang: "en",
      direction: "vi-en",
    };
    const result = await callAnyrouter(
      env,
      [
        { role: "system", content: ENGLISH_TRANSLATION_SYSTEM_PROMPT },
        { role: "user", content: buildEnglishCandidatePrompt(pair) },
      ],
      {
        json: true,
        modelSpec: model,
        task: "translate",
        timeoutMs: 60_000,
        maxTokens: 2_048,
        accept: (content) => parseRepairCandidate(content) !== null,
        sensitive: true,
        strictOutput: true,
        maxOutputChars: QA_MAX_JSON_CHARS * 2,
      }
    );
    const candidate = parseRepairCandidate(result.content);
    if (!candidate) return [{ id: c.id, valid: false, metrics: {} }];
    const names = extractProtectedTerms(text).names;
    const outLower = `${candidate.title}\n${candidate.summary}`.toLowerCase();
    const ref = contentWords(`${c.reference.title}\n${c.reference.summary}`);
    const got = contentWords(`${candidate.title}\n${candidate.summary}`);
    const hit = [...ref].filter((w) => got.has(w)).length;
    return [
      {
        id: c.id,
        valid: true,
        metrics: {
          nameKeep: names.length
            ? names.filter((n) => outLower.includes(n.toLowerCase())).length /
              names.length
            : 1,
          refRecall: ref.size ? hit / ref.size : null,
        },
        output: candidate,
      },
    ];
  },
  quality: (r) => {
    const valid = r.filter((x) => x.valid).length / Math.max(1, r.length);
    return (
      valid *
      (0.4 * (mean(r.map((x) => x.metrics.nameKeep)) ?? 0) +
        0.6 * (mean(r.map((x) => x.metrics.refRecall)) ?? 0))
    );
  },
};

const reviewStep: StepDef = {
  envVar: "ANYROUTER_REVIEW_MODEL",
  primary: "pass/fail agreement with stored qa_rating (silver)",
  concreteOnly: true,
  units: one,
  async run(env, [c], { model }) {
    const pair: TranslationPair = {
      source: c.source,
      candidate: c.candidate,
      sourceLang: "en",
      targetLang: "vi",
      direction: "en-vi",
    };
    const { review } = await requestReview(
      env,
      pair,
      model,
      QA_REVIEW_TIMEOUT_MS
    );
    const passes = reviewPasses(
      review,
      detectHardSemanticFailures(pair, review)
    );
    return [
      {
        id: c.id,
        valid: true,
        metrics: {
          agree: Number(passes === c.silver.passes),
          fidelity: review.fidelity,
        },
        output: { verdict: review.verdict, fidelity: review.fidelity, passes },
      },
    ];
  },
  quality: (r) =>
    (mean(r.map((x) => x.metrics.agree)) ?? 0) *
    (r.filter((x) => x.valid).length / Math.max(1, r.length)),
};

const tldrStep: StepDef = {
  envVar: "ANYROUTER_TLDR_MODEL",
  primary:
    "bilingual 0.2 + review/digest.ts checks per bullet 0.3 + blind judge (grounded 0.25, informative 0.1, natural VI 0.15)",
  judged: true,
  units: one,
  async run(env, [c], { model }) {
    const res = await generateTldr(env, c.items);
    const en = res.bullets_en;
    if (en.length === 0)
      return [{ id: c.id, valid: false, metrics: { bilingual: 0 } }];
    const items = c.items as {
      id: string;
      title: string;
      summary?: string;
      title_vi?: string;
    }[];
    // Placeholder URLs: the bench checks the text, not the links.
    const sources = items.map((i) => ({
      ...i,
      url: `https://example.com/${i.id}`,
    }));
    const auto = digestAutoChecks({
      date: c.id,
      bullets_en: en,
      bullets_vi: res.bullets_vi,
      stories: sources,
      sources,
    });
    const bullets = en.length + res.bullets_vi.length;
    const rate = (row: string) =>
      Math.min(1, (auto[row]?.length ?? 0) / bullets);
    const issueRate = Math.min(
      1,
      Object.values(auto).reduce((a, x) => a + x.length, 0) / bullets
    );
    const j = await judged(env, model, "tldr", items, {
      bullets_en: en,
      bullets_vi: res.bullets_vi,
    });
    return [
      {
        id: c.id,
        valid: true,
        metrics: {
          bilingual: Number(res.bullets_vi.length > 0),
          checksClean: 1 - issueRate,
          lengthIssue: rate("length"),
          voiceIssue: rate("voice"),
          numbersIssue: rate("numbers"),
          idsIssue: rate("ids"),
          bullets: en.length,
          ...j.metrics,
        },
        output: {
          auto,
          worst: j.worst,
          bullets_en: en,
          bullets_vi: res.bullets_vi,
        },
      },
    ];
  },
  quality: (r) =>
    weighted(r, [
      [0.2, "bilingual"],
      [0.3, "checksClean"],
      [0.25, "j_grounded"],
      [0.1, "j_informative"],
      [0.15, "j_natural_vi"],
    ]),
};

const clusterStep: StepDef = {
  envVar: "ANYROUTER_MODEL",
  primary: "same-story F1 vs duplicate_of (silver)",
  units: one,
  async run(env, [c]) {
    // A failed chain returns no clusters and model null; that is no answer,
    // not a "no duplicates" verdict, so it must not score as one.
    const { clusters, model } = await clusterSimilar(
      env,
      c.newItems,
      c.existing
    );
    const canonical = c.existing[0].id;
    const predicted = new Set(
      clusters
        .filter((cl) => cl.existing?.includes(canonical))
        .flatMap((cl) => cl.new ?? [])
    );
    const gold = new Set<number>(c.silver.sameStory);
    const tp = [...predicted].filter((i) => gold.has(i)).length;
    return [
      {
        id: c.id,
        valid: model !== null,
        metrics: { tp, fp: predicted.size - tp, fn: gold.size - tp },
        output: clusters,
      },
    ];
  },
  quality: (r) => {
    const sum = (k: string) => r.reduce((a, x) => a + (x.metrics[k] ?? 0), 0);
    const tp = sum("tp");
    const p = tp / Math.max(1, tp + sum("fp"));
    const rc = tp / Math.max(1, tp + sum("fn"));
    return p + rc ? (2 * p * rc) / (p + rc) : 0;
  },
};

const canonicals = (): string[] =>
  JSON.parse(
    readFileSync(path.join(benchDir, "topics-canonicals.json"), "utf-8")
  ) as string[];

const topicsStep: StepDef = {
  envVar: "ANYROUTER_MODEL",
  primary: "canonical mapping accuracy vs topics table (silver)",
  units: (cases) => chunk(cases, 25),
  async run(env, unit, { model }) {
    const names = unit.map((c) => c.name as string);
    const existing = canonicals();
    // Silver targets must be offered, as they are in prod's table.
    for (const c of unit)
      if (
        c.silver.canonical !== c.name &&
        !existing.includes(c.silver.canonical)
      )
        existing.unshift(c.silver.canonical);
    const { content } = await callAnyrouter(
      env,
      [{ role: "user", content: buildTopicMappingPrompt(names, existing) }],
      { json: true, modelSpec: model }
    );
    const mapping = parseTopicMappingResponse(content, names, existing);
    return unit.map((c) => ({
      id: c.id,
      valid: true,
      metrics: { agree: Number(mapping.get(c.name) === c.silver.canonical) },
      output: mapping.get(c.name),
    }));
  },
  quality: (r) => mean(r.map((x) => x.metrics.agree)) ?? 0,
};

export const STEPS: Record<string, StepDef> = {
  score: scoreStep,
  decision: systemOneStep("ANYROUTER_DECISION_MODEL", true),
  jev: systemOneStep("ANYROUTER_JEV_MODEL", false),
  "translate-en-vi": translateEnVi,
  "en-summary": enSummaryStep,
  explain: explainStep,
  "translate-vi-en": translateViEn,
  review: reviewStep,
  tldr: tldrStep,
  cluster: clusterStep,
  topics: topicsStep,
  "draft-repair": draftRepairStep,
  "rule-extraction": ruleExtractionStep,
  ...REVIEW_QUEUE_STEPS,
};

/** Env pinned to one model for one step; the knowledge stub feeds real
 *  active rules (fixtures/bench/knowledge-rules.json) to glossary reads. */
export function stepEnv(step: string, model: string): Env {
  const rules = JSON.parse(
    readFileSync(path.join(benchDir, "knowledge-rules.json"), "utf-8")
  ) as unknown[];
  const db = stubDb((sql) =>
    /FROM translation_knowledge/i.test(sql) ? rules : []
  );
  const def = STEPS[step];
  const overrides: Partial<Record<ModelVar, string>> = {
    [def.envVar]: model,
  };
  return benchEnv(overrides, db);
}
