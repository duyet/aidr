import {
  AUDIENCES,
  type Audience,
  KINDS,
  type Kind,
  MODALITIES,
  type Modality,
} from "../src/lib/tag-facets.js";
import { fetchWithApiKeys, parseApiKeys } from "./api-keys.js";
import { IMPORTANCE_RUBRIC } from "./importance-rubric.js";
import { isTrippedForRun, recordRunOutcome } from "./llm/breaker.js";
import { logLlmCall, newLlmCallId } from "./llm/call-log.js";
import type { ScorerFacet, ScorerFacets } from "./tag-facets.js";
import { sanitizeError } from "./telemetry-safe.js";
import type { Env } from "./types.js";

export const JEV_DEFAULT_MODEL = "typesafe/jev";

export const JEV_SCORE_LEVELS = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
] as const;

export const JEV_IMPORTANCE_LEVELS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
] as const;

const JEV_ENTITY_TAGS = [
  "none",
  "openai",
  "anthropic",
  "google",
  "meta",
  "xai",
  "microsoft",
  "amazon",
  "nvidia",
  "deepseek",
] as const;

const JEV_THEME_TAGS = [
  "none",
  "llm",
  "agent",
  "open-source",
  "inference",
  "reasoning",
  "safety",
  "regulation",
  "funding",
  "coding",
] as const;

export const KIND_DEFINITIONS: Readonly<Record<Kind, string>> = {
  release: "a new model, product or feature ships or launches",
  research: "a paper, study or research result",
  funding: "a funding round, acquisition, deal, IPO or valuation",
  policy: "a law, regulation, court ruling or government action",
  benchmark: "a benchmark, leaderboard or evaluation result",
  "open-source": "open weights or an open-source code release",
  tutorial: "a how-to, guide or walkthrough",
  opinion: "an essay, opinion, interview or analysis",
  incident: "an outage, breach, hack, leak or failure",
  people: "a hire, departure or leadership change",
};

export const MODALITY_DEFINITIONS: Readonly<Record<"none" | Modality, string>> =
  {
    none: "not about one kind of AI",
    text: "language models and chat",
    image: "image generation or vision",
    video: "video generation",
    audio: "speech, voice or music",
    code: "coding models and developer tools",
    agents: "agents that act on their own",
    robotics: "robots and self-driving",
  };

export const AUDIENCE_DEFINITIONS: Readonly<Record<"none" | Audience, string>> =
  {
    none: "a general reader",
    builder: "engineers who build with AI",
    researcher: "AI researchers",
    business: "investors, executives and markets",
  };

const BUILDER_CATEGORY_TAGS: Record<string, string> = {
  Tools: "devtools",
  Frameworks: "framework",
  Data: "data-engineering",
  "Open Source": "open-source",
};

type SystemOneQuestionType = "noul" | "choice" | "score";

type SystemOneCriteria = string[] | Record<string, string | null>;

interface SystemOneQuestion {
  type: SystemOneQuestionType;
  instructions: string;
  criteria?: SystemOneCriteria;
}

export type SystemOneQuestions = Record<string, SystemOneQuestion>;

export interface SystemOneAnswer {
  type: SystemOneQuestionType;
  noul?: number;
  choice?: string;
  score?: string | number;
  legend?: string[];
  probabilities?: Record<string, number> | number[];
  confidence?: number;
}

interface SystemOneResponse {
  model: string;
  answers: unknown;
  usage?: { input_tokens?: number; output_tokens?: number; cost?: number };
  anyrouter_metadata?: {
    model?: string;
    requestId?: string;
    upstream?: { provider?: string };
  };
}

interface SystemOneResult {
  answers: Record<string, SystemOneAnswer>;
  inputTokens: number;
  /** AnyRouter's charge for the call, in USD; null when the response has none. */
  costUsd?: number | null;
  upstreamModel: string;
  upstreamProvider: string;
}

export function servedByJev(result: SystemOneResult): boolean {
  if (!/^(?:jev\b|typesafe\/jev\b)/i.test(result.upstreamModel)) return false;
  return !result.upstreamProvider || /typesafe/i.test(result.upstreamProvider);
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function parseProbabilities(
  value: unknown
): SystemOneAnswer["probabilities"] | undefined {
  if (Array.isArray(value)) {
    return value.every((p) => finiteNumber(p) !== undefined)
      ? (value as number[])
      : undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const entries = Object.entries(value);
  return entries.every(([, p]) => finiteNumber(p) !== undefined)
    ? (Object.fromEntries(entries) as Record<string, number>)
    : undefined;
}

/**
 * Parses the `answers` map at the boundary: an entry that is not an object
 * with a known `type` is dropped, and a field of the wrong shape is cut from
 * its entry. A dropped entry reads as a missing answer, so the caller's
 * decoder returns null and the item falls to the next hop. Returns null when
 * nothing usable is left.
 *
 * Drex Max returns `score` as the expected level index (a float) and keys
 * `probabilities` by index ("0".."N-1"), not by legend label; both pass.
 */
export function parseSystemOneAnswers(
  raw: unknown
): Record<string, SystemOneAnswer> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const answers: Record<string, SystemOneAnswer> = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (e.type !== "noul" && e.type !== "choice" && e.type !== "score")
      continue;
    const answer: SystemOneAnswer = { type: e.type };
    const noul = finiteNumber(e.noul);
    if (noul !== undefined) answer.noul = noul;
    if (typeof e.choice === "string") answer.choice = e.choice;
    const score = finiteNumber(e.score);
    if (score !== undefined) answer.score = score;
    else if (typeof e.score === "string") answer.score = e.score;
    if (Array.isArray(e.legend) && e.legend.every((l) => typeof l === "string"))
      answer.legend = e.legend as string[];
    const probabilities = parseProbabilities(e.probabilities);
    if (probabilities) answer.probabilities = probabilities;
    const confidence = finiteNumber(e.confidence);
    if (confidence !== undefined) answer.confidence = confidence;
    answers[id] = answer;
  }
  return Object.keys(answers).length > 0 ? answers : null;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function jevModelId(env: Env): string {
  const first = (env.ANYROUTER_JEV_MODEL ?? "").split(",")[0]?.trim();
  return first || JEV_DEFAULT_MODEL;
}

export function decisionModelId(env: Env): string | null {
  const first = (env.ANYROUTER_DECISION_MODEL ?? "").split(",")[0]?.trim();
  return first || null;
}

export function isSystemOneConfigured(env: Env): boolean {
  return Boolean(env.ANYROUTER_API_KEY);
}

export async function callSystemOne(
  env: Env,
  state: string | object | unknown[],
  questions: SystemOneQuestions,
  task: "review" | "score" = "review",
  model: string = jevModelId(env),
  timeoutMs = 30_000
): Promise<SystemOneResult | null> {
  if (!isSystemOneConfigured(env)) return null;
  if (!questions || Object.keys(questions).length === 0) return null;
  if (isTrippedForRun(task, model)) return null;
  const baseUrl = env.ANYROUTER_BASE_URL || "https://anyrouter.dev/api/v1";
  const attemptStartedAt = Date.now();
  const callId = newLlmCallId();
  let promptChars = 0;
  try {
    promptChars = JSON.stringify(state)?.length ?? 0;
  } catch {
    promptChars = 0;
  }
  const fail = (error: string): null => {
    logLlmCall({
      ts: attemptStartedAt,
      task,
      model,
      ok: false,
      tokens: 0,
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      durationMs: Date.now() - attemptStartedAt,
      error,
      promptChars,
      responseSnippet: null,
      callId,
    });
    return null;
  };
  let res: Response;
  try {
    const body = JSON.stringify({ state, model, questions });
    const signal = AbortSignal.timeout(timeoutMs);
    res = await fetchWithApiKeys(
      "anyrouter",
      parseApiKeys(env.ANYROUTER_API_KEY, "ANYROUTER_API_KEY"),
      (key) =>
        fetch(`${baseUrl}/systemone`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
            "HTTP-Referer": "https://aidr.today",
            "X-Title": "AI;DR",
            "X-AnyRouter-Title": "AI;DR",
            "X-AnyRouter-Source": "web-app",
            "X-AnyRouter-Categories": "writing-assistant",
          },
          body,
          signal,
        })
    );
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      recordRunOutcome(task, model, true);
      console.error(`jev systemone request timed out after ${timeoutMs}ms`);
      return fail(`jev systemone request timed out after ${timeoutMs}ms`);
    }
    const safe = sanitizeError(error);
    const message = safe?.message ?? "Provider request failed";
    console.error("jev systemone request failed:", message);
    return fail(`jev systemone request failed: ${message}`);
  }
  recordRunOutcome(task, model, false);
  let bodyRes: Response;
  try {
    bodyRes = res.clone();
  } catch (error) {
    const safe = sanitizeError(error);
    const message = safe?.message ?? "Provider response invalid";
    console.error("jev systemone response unreadable:", message);
    return fail(`jev systemone response unreadable: ${message}`);
  }
  if (!res.ok) {
    void bodyRes.body?.cancel().catch(() => {});
    console.error("jev systemone request failed:", res.status);
    return fail(`jev systemone request failed: ${res.status}`);
  }
  let data: SystemOneResponse;
  try {
    data = (await bodyRes.json()) as SystemOneResponse;
  } catch (error) {
    const safe = sanitizeError(error);
    const message = safe?.message ?? "Provider returned an invalid response";
    console.error("jev systemone bad JSON:", message);
    return fail(`jev systemone bad JSON: ${message}`);
  }
  const answers =
    data && typeof data === "object"
      ? parseSystemOneAnswers(data.answers)
      : null;
  if (!answers) {
    console.error("jev systemone response missing answers");
    return fail("jev systemone response missing answers");
  }
  const inputTokens = finiteNumber(data.usage?.input_tokens) ?? 0;
  const costUsd = finiteNumber(data.usage?.cost) ?? null;
  const upstreamModel = typeof data.model === "string" ? data.model : "";
  const upstreamProvider = data.anyrouter_metadata?.upstream?.provider ?? "";
  logLlmCall({
    ts: attemptStartedAt,
    task,
    model,
    ok: true,
    tokens: inputTokens,
    promptTokens: inputTokens,
    completionTokens: null,
    cachedTokens: null,
    durationMs: Date.now() - attemptStartedAt,
    error: null,
    promptChars,
    responseSnippet: null,
    callId,
    costUsd,
    route:
      upstreamModel && upstreamModel !== model
        ? [model, upstreamModel]
        : [model],
    provider: upstreamProvider || null,
    requestId: data.anyrouter_metadata?.requestId ?? null,
  });
  return {
    answers,
    inputTokens,
    costUsd,
    upstreamModel,
    upstreamProvider,
  };
}

export function noulProb(
  answers: Record<string, SystemOneAnswer>,
  id: string
): number | null {
  const a = answers[id];
  if (!a || typeof a.noul !== "number" || !Number.isFinite(a.noul)) return null;
  return clamp01(a.noul);
}

export function scoreNorm(
  answers: Record<string, SystemOneAnswer>,
  id: string,
  criteria: string[]
): number | null {
  const a = answers[id];
  if (!a) return null;
  if (typeof a.score === "string" && criteria.length > 1) {
    const idx = criteria.indexOf(a.score);
    if (idx >= 0) return idx / (criteria.length - 1);
  }
  const probs = a.probabilities;
  if (Array.isArray(probs) && probs.length === criteria.length) {
    let best = 0;
    let bestIdx = 0;
    for (let i = 0; i < probs.length; i++) {
      const v = typeof probs[i] === "number" ? (probs[i] as number) : 0;
      if (v > best) {
        best = v;
        bestIdx = i;
      }
    }
    return bestIdx / (criteria.length - 1);
  }
  if (probs && typeof probs === "object") {
    let best = -1;
    let bestKey = "";
    for (const [k, v] of Object.entries(probs)) {
      if (typeof v === "number" && v > best) {
        best = v;
        bestKey = k;
      }
    }
    const idx = criteria.indexOf(bestKey);
    if (idx >= 0) return idx / (criteria.length - 1);
  }
  return null;
}

export function submissionRelevanceFromJev(
  answers: Record<string, SystemOneAnswer>
): { relevance: number; note: string } | null {
  const aiTech = noulProb(answers, "is_ai_tech");
  const spam = noulProb(answers, "is_spam");
  if (aiTech === null || spam === null) return null;
  const relevance = clamp01(aiTech * (1 - spam));
  return {
    relevance,
    note: `jev ai_tech=${aiTech.toFixed(2)} spam=${spam.toFixed(2)}`,
  };
}

export const SUGGESTION_QUALITY_LEVELS = [
  "reject",
  "weak",
  "good",
  "excellent",
] as const;

export function suggestionVerdictFromJev(
  answers: Record<string, SystemOneAnswer>
): { valid: boolean; rating: number; note: string } | null {
  const improvement = noulProb(answers, "is_improvement");
  if (improvement === null) return null;
  const quality =
    scoreNorm(answers, "quality", [...SUGGESTION_QUALITY_LEVELS]) ??
    improvement;
  const rating = clamp01((improvement + quality) / 2);
  return {
    valid: improvement >= 0.6,
    rating,
    note: `jev improvement=${improvement.toFixed(2)} quality=${quality.toFixed(2)}`,
  };
}

function choiceCriteriaMap(
  options: readonly string[],
  definitions: Readonly<Record<string, string>> = {}
): Record<string, string | null> {
  return Object.fromEntries(
    options.map((option) => [option, definitions[option] ?? null])
  );
}

export function jevScoreQuestions(
  categories: readonly string[],
  builderCategories: readonly string[] = [],
  definitions: Readonly<Record<string, string>> = {},
  categoryRule = ""
): SystemOneQuestions {
  return {
    is_ai_tech: {
      type: "noul",
      instructions:
        "This is genuinely AI or tech news (models, research, products, companies, regulation, or infrastructure), not an unrelated link.",
    },
    importance: {
      type: "score",
      instructions: `How important is this to someone who follows AI news? ${IMPORTANCE_RUBRIC}`,
      criteria: [...JEV_IMPORTANCE_LEVELS],
    },
    quality: {
      type: "score",
      instructions:
        "How source-backed is the writing? 0-4 is a thin duplicate, unnamed blog, or press-release fluff. 5-7 is competent secondary coverage. 8-9 is primary reporting or original research with a named publisher.",
      criteria: [...JEV_SCORE_LEVELS],
    },
    category: {
      type: "choice",
      instructions: "Which single category fits this story?",
      criteria: choiceCriteriaMap(categories, definitions),
    },
    ...(builderCategories.length > 0 && {
      builder: {
        type: "choice" as const,
        instructions:
          `Is this story mainly for AI and data engineers who build with it? Choose none unless the story is mainly about one of these. ${categoryRule}`.trim(),
        criteria: choiceCriteriaMap(["none", ...builderCategories], {
          none: "general AI news, not mainly about tools, frameworks, data engineering, or an open-source code release",
          ...definitions,
        }),
      },
    }),
    entity: {
      type: "choice",
      instructions:
        "Which company or model family is this mainly about? Choose none if no specific one stands out.",
      criteria: choiceCriteriaMap(JEV_ENTITY_TAGS),
    },
    theme: {
      type: "choice",
      instructions: "Which theme fits best? Choose none if nothing fits.",
      criteria: choiceCriteriaMap(JEV_THEME_TAGS),
    },
    content_kind: {
      type: "choice",
      instructions: "What kind of story is this?",
      criteria: choiceCriteriaMap(KINDS, KIND_DEFINITIONS),
    },
    modality: {
      type: "choice",
      instructions:
        "Which kind of AI is this mainly about? Choose none if it is not about one.",
      criteria: choiceCriteriaMap(
        ["none", ...MODALITIES],
        MODALITY_DEFINITIONS
      ),
    },
    audience: {
      type: "choice",
      instructions: "Who is this story mainly for?",
      criteria: choiceCriteriaMap(["none", ...AUDIENCES], AUDIENCE_DEFINITIONS),
    },
  };
}

interface JevScoreJudgment {
  relevance: number;
  importance: number;
  quality: number;
  category: string;
  tags: string[];
  facets?: ScorerFacets;
}

function choiceProbability(
  answers: Record<string, SystemOneAnswer>,
  id: string,
  options: readonly string[]
): ScorerFacet | undefined {
  const value = choiceOf(answers, id, options);
  if (!value || value === "none") return undefined;
  const probs = answers[id]?.probabilities;
  const p = Array.isArray(probs)
    ? probs[options.indexOf(value)]
    : probs && typeof probs === "object"
      ? probs[value]
      : answers[id]?.confidence;
  return { value, p: typeof p === "number" && Number.isFinite(p) ? p : 0 };
}

export function scorerFacetsFromJev(
  answers: Record<string, SystemOneAnswer>
): ScorerFacets {
  const facets: ScorerFacets = {};
  const kind = choiceProbability(answers, "content_kind", KINDS);
  const modality = choiceProbability(answers, "modality", [
    "none",
    ...MODALITIES,
  ]);
  const audience = choiceProbability(answers, "audience", [
    "none",
    ...AUDIENCES,
  ]);
  if (kind) facets.kind = kind;
  if (modality) facets.modality = modality;
  if (audience) facets.audience = audience;
  return facets;
}

function choiceOf(
  answers: Record<string, SystemOneAnswer>,
  id: string,
  options: readonly string[]
): string {
  const a = answers[id];
  if (!a || options.length === 0) return "";
  if (typeof a.choice === "string") {
    const exact = options.find((option) => option === a.choice);
    if (exact) return exact;
    const folded = options.find(
      (option) => option.toLowerCase() === a.choice?.toLowerCase()
    );
    if (folded) return folded;
  }
  const probs = a.probabilities;
  if (Array.isArray(probs) && probs.length === options.length) {
    let best = -1;
    let bestIdx = 0;
    for (let i = 0; i < probs.length; i++) {
      const v = typeof probs[i] === "number" ? probs[i] : 0;
      if (v > best) {
        best = v;
        bestIdx = i;
      }
    }
    return options[bestIdx] ?? "";
  }
  if (probs && typeof probs === "object" && !Array.isArray(probs)) {
    let best = -1;
    let bestKey = "";
    for (const [key, value] of Object.entries(probs)) {
      if (typeof value === "number" && value > best) {
        best = value;
        bestKey = key;
      }
    }
    const exact = options.find((option) => option === bestKey);
    if (exact) return exact;
  }
  return "";
}

function scoreLevelIndex(
  answers: Record<string, SystemOneAnswer>,
  id: string,
  levels: readonly string[]
): number | null {
  const a = answers[id];
  if (a && typeof a.score === "string") {
    const idx = levels.indexOf(a.score);
    if (idx >= 0) return idx;
  }
  const norm = scoreNorm(answers, id, [...levels]);
  if (norm === null || levels.length < 2) return null;
  return Math.round(norm * (levels.length - 1));
}

export function importanceFromJev(
  answers: Record<string, SystemOneAnswer>
): number | null {
  const a = answers.importance;
  if (!a) return null;
  const top = JEV_IMPORTANCE_LEVELS.length - 1;
  const toScale = (index: number) =>
    Number((1 + Math.min(top, Math.max(0, index))).toFixed(2));
  const probs = a.probabilities;
  const entries: [number, number][] = Array.isArray(probs)
    ? probs.map((p, i) => [i, p])
    : probs && typeof probs === "object"
      ? Object.entries(probs).map(([k, p]) => [Number(k), p])
      : [];
  let mass = 0;
  let weighted = 0;
  for (const [index, p] of entries) {
    if (!Number.isInteger(index) || index < 0 || index > top) continue;
    if (typeof p !== "number" || !Number.isFinite(p) || p <= 0) continue;
    mass += p;
    weighted += index * p;
  }
  if (mass > 0) return toScale(weighted / mass);
  const score = a.score;
  if (typeof score === "number" && Number.isFinite(score)) {
    return score >= 0 && score <= top ? toScale(score) : null;
  }
  if (typeof score === "string") {
    const index = JEV_IMPORTANCE_LEVELS.indexOf(
      score as (typeof JEV_IMPORTANCE_LEVELS)[number]
    );
    if (index >= 0) return toScale(index);
  }
  return null;
}

export function scoreJudgmentFromJev(
  answers: Record<string, SystemOneAnswer>,
  categories: readonly string[],
  builderCategories: readonly string[] = []
): JevScoreJudgment | null {
  const relevance = noulProb(answers, "is_ai_tech");
  const importance = importanceFromJev(answers);
  const quality = scoreLevelIndex(answers, "quality", JEV_SCORE_LEVELS);
  if (relevance === null || importance === null || quality === null) {
    return null;
  }
  const builderPick = builderCategories.length
    ? choiceOf(answers, "builder", ["none", ...builderCategories])
    : "";
  const builder = builderPick === "none" ? "" : builderPick;
  const category = builder || choiceOf(answers, "category", categories);
  const tags = [
    choiceOf(answers, "entity", JEV_ENTITY_TAGS),
    choiceOf(answers, "theme", JEV_THEME_TAGS),
    BUILDER_CATEGORY_TAGS[builder] ?? "",
  ].filter((tag, i, all) => tag && tag !== "none" && all.indexOf(tag) === i);
  const facets = scorerFacetsFromJev(answers);
  return {
    relevance,
    importance,
    quality,
    category,
    tags,
    ...(Object.keys(facets).length > 0 ? { facets } : {}),
  };
}
