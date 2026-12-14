import {
  AUDIENCES,
  KINDS,
  MODALITIES,
  normalizeFacetValue,
} from "../../src/lib/tag-facets.js";
import { isProviderFailure } from "../bugsink.js";
import { chunk } from "../chunk.js";
import { mapWithConcurrency } from "../concurrency.js";
import { IMPORTANCE_BANDS } from "../importance-rubric.js";
import { LLM_STEP } from "../ingest/context.js";
import {
  type JevScoreItem,
  type JevScoreReviewOutcome,
  jevPanelRelevance,
  reviewScoredItemsWithJevPanel,
} from "../jev-panel/score-review.js";
import {
  AUDIENCE_DEFINITIONS,
  callSystemOne,
  decisionModelId,
  isSystemOneConfigured,
  jevModelId,
  jevScoreQuestions,
  KIND_DEFINITIONS,
  MODALITY_DEFINITIONS,
  scoreJudgmentFromJev,
  servedByJev,
} from "../systemone.js";
import type { ScorerFacet, ScorerFacets } from "../tag-facets.js";
import type { Env } from "../types.js";
import { callAnyrouter } from "./call.js";
import {
  BUILDER_CATEGORIES,
  CATEGORIES,
  CATEGORY_DEFINITIONS,
  CATEGORY_RULE,
  CORE_CATEGORIES,
} from "./categories.js";
import { parseJson } from "./json.js";
import { fenceUntrusted } from "./prompt-safety.js";
import { SCORE_SLICE_MAX_MS } from "./timeouts.js";

export const SCORE_BATCH_SIZE = 5;
export const SCORE_CONCURRENCY = 3;
export interface ScoreInput {
  i: number;
  title: string;
  summary?: string;
  source: string;
  id?: string;
}

export function scoreBatchPrompt(batch: ScoreInput[]): string {
  return `You are scoring AI/tech news items for relevance, importance, and source-backed quality.
For each item, return relevance (0-1, is this genuinely AI/tech news), importance (1-10), quality (0-10), category (exactly one from the list below), tags — 3 to 6 topic labels per item — and kind, modality and audience (each exactly one value from its list below).
In scope, even when the name is new and not in the tag list: a model release, a new kind of model (language, world, video, speech, open weights, mixture-of-experts), and a new AI lab. An unfamiliar name is not a reason to lower relevance.

Categories (pick the most specific one that fits):
${CATEGORIES.map((name) => `- ${name}: ${CATEGORY_DEFINITIONS[name]}.`).join("\n")}
${CATEGORY_RULE}

Kind (what kind of story):
${KINDS.map((name) => `- ${name}: ${KIND_DEFINITIONS[name]}.`).join("\n")}

Modality (which kind of AI it is mainly about; "none" when it is not about one):
${(["none", ...MODALITIES] as const).map((name) => `- ${name}: ${MODALITY_DEFINITIONS[name]}.`).join("\n")}

Audience (who it is mainly for):
${(["none", ...AUDIENCES] as const).map((name) => `- ${name}: ${AUDIENCE_DEFINITIONS[name]}.`).join("\n")}

Importance rubric (use the whole scale; most items are not 7+):
${IMPORTANCE_BANDS.map((band) => `- ${band.range}: ${band.meaning}.`).join("\n")}

Quality rubric (this is what ranking multiplies — be strict):
- 8–10: primary reporting or original research with a named publisher/host, concrete facts, not a rewrite of another headline.
- 5–7: competent secondary coverage that still cites a real source.
- 1–4: thin duplicate, unnamed blog, SEO recap, or press-release fluff with no independent sourcing. Prefer the source-backed item when two headlines cover the same event.
- Penalize items whose \`source\` is a discussion aggregator with no article body; they can still be relevant but quality stays modest unless the linked piece is primary.

Topic label rules (this feeds a dynamic topic taxonomy, so consistency matters):
- lowercase-kebab-case only, e.g. "open-source", "multi-agent" — never spaces, underscores, or camelCase.
- Mix specific entities (anthropic, openai, nvidia, qwen) with themes (multi-agent, open-source, fine-tuning, regulation).
- Always use the same canonical spelling for the same concept: singular not plural ("llm" not "llms"), one standard hyphenation not synonyms ("open-source" not "opensource" or "oss"), no near-duplicates. If a topic could be phrased multiple ways, pick the most common/obvious industry term.
- Prefer these canonical tags whenever they apply (reuse EXACTLY as written, don't invent variants):
  entities: openai, anthropic, google, meta, xai, x, microsoft, amazon, nvidia, huggingface, deepseek, mistral, alibaba, apple, perplexity, together, fireworks, stability, claude, fable, opus, sonnet, haiku, gpt, gemini, grok, kimi, llama, qwen, gemma, phi, glm, olmo, codex, claude-code, cursor, composer, copilot, windsurf, openrouter, ollama, vllm, cloudflare, workers-ai, langchain, langgraph, crewai, autogen, mastra, pydantic-ai, llamaindex, dspy, agents-sdk, databricks, snowflake, elon-musk, sam-altman
  themes: llm, agent, multi-agent, agentic, harness, inference, open-source, fine-tuning, benchmark, reasoning, safety, regulation, funding, chips, gpu, infra, robotics, coding, rag, mcp, multimodal, diffusion, vision-language, framework, devtools, data-engineering, vector-database, embedding, mlops, eval, security, healthcare, jobs, education, science, energy, data-center, export-controls, image-generation, video-generation, music, journalism, marketing, advertising
  benchmarks: swe-bench, swe-bench-pro, livecodebench, arc-agi, arc-agi-2, mmlu, aider-polyglot
  Only invent a new tag when nothing above (or an equally obvious industry term) fits — new model/product names are encouraged when they recur.
- 3-6 tags per item — enough to be genuinely browsable/filterable, not a single catch-all tag.

${fenceUntrusted(
  "untrusted_items",
  batch.map(({ i, title, summary, source }) => ({ i, title, summary, source }))
)}

Respond with strict JSON only: {"results":[{"i":0,"relevance":0.9,"importance":7,"quality":8,"category":"Models","tags":["anthropic","claude","multi-agent","open-source"],"kind":"release","modality":"text","audience":"builder"}]}`;
}

export interface ScoreResult {
  i: number;
  relevance: number;
  importance: number;
  quality: number;
  category: string;
  tags: string[];
  /** Kind, modality and audience, kept only when they name a closed value. */
  facets?: ScorerFacets;
  tokens: number;
  jevReview?: JevScoreReviewOutcome;
}

/** The chat rubric gives no probability; its answers are stored at this. */
export const CHAT_FACET_CONFIDENCE = 0.6;

function scorerFacet(
  facet: "kind" | "modality" | "audience",
  raw: unknown
): ScorerFacet | undefined {
  const answer =
    typeof raw === "string"
      ? { value: raw, p: CHAT_FACET_CONFIDENCE }
      : raw && typeof raw === "object"
        ? (raw as { value?: unknown; p?: unknown })
        : null;
  if (!answer || typeof answer.value !== "string") return undefined;
  const value = normalizeFacetValue(facet, answer.value);
  const p =
    typeof answer.p === "number" && Number.isFinite(answer.p) ? answer.p : 0;
  return value ? { value, p: clamp(p, 0, 1) } : undefined;
}

function facetsField(facets: ScorerFacets): { facets?: ScorerFacets } {
  return Object.keys(facets).length > 0 ? { facets } : {};
}

export function sanitizeScorerFacets(
  entry: Record<string, unknown>
): ScorerFacets {
  const source =
    entry.facets && typeof entry.facets === "object"
      ? (entry.facets as Record<string, unknown>)
      : entry;
  const facets: ScorerFacets = {};
  for (const facet of ["kind", "modality", "audience"] as const) {
    const answer = scorerFacet(facet, source[facet]);
    if (answer) facets[facet] = answer;
  }
  return facets;
}

const CATEGORY_BY_LOWER = new Map<string, string>(
  CATEGORIES.map((c) => [c.toLowerCase(), c])
);

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const tag = raw
    .toLowerCase()
    .trim()
    .replace(/[_\s/]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  return tag && tag.length <= 40 ? tag : null;
}

function strictNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function sanitizeScoreResults(
  raw: unknown,
  batch: ScoreInput[],
  tokensPerItem: number
): ScoreResult[] {
  if (!Array.isArray(raw)) return [];
  const validIndexes = new Set(batch.map((b) => b.i));
  const seen = new Set<number>();
  const out: ScoreResult[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const i = strictNumber(e.i);
    if (i === null || !Number.isInteger(i) || !validIndexes.has(i)) continue;
    if (seen.has(i)) continue;
    const relevance = strictNumber(e.relevance);
    const importance = strictNumber(e.importance);
    const quality = strictNumber(e.quality);
    if (relevance === null || importance === null || quality === null) continue;
    seen.add(i);
    const category =
      typeof e.category === "string"
        ? (CATEGORY_BY_LOWER.get(e.category.trim().toLowerCase()) ?? "")
        : "";
    const tags = Array.isArray(e.tags)
      ? [
          ...new Set(
            e.tags
              .map(normalizeTag)
              .filter((t): t is string => t !== null)
              .slice(0, 6)
          ),
        ]
      : [];
    out.push({
      i,
      relevance: clamp(relevance, 0, 1),
      importance: clamp(importance, 0, 10),
      quality: clamp(quality, 0, 10),
      category,
      tags,
      ...facetsField(sanitizeScorerFacets(e)),
      tokens: tokensPerItem,
    });
  }
  return out;
}

export const SCORE_DECISION_TIMEOUT_MS = 15_000;
export const SCORE_JEV_TIMEOUT_MS = 30_000;
const SCORE_STEP_SLACK_MS = 1_000;

function workflowTimeoutMs(timeout: string): number {
  const amount = Number.parseInt(timeout, 10);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (/\bseconds?\b/i.test(timeout)) return amount * 1_000;
  if (/\bhours?\b/i.test(timeout)) return amount * 3_600_000;
  return amount * 60_000;
}

export function scoreChatTimeoutMs(
  stepTimeoutMs = workflowTimeoutMs(LLM_STEP.timeout)
): number {
  const hops = SCORE_DECISION_TIMEOUT_MS + SCORE_JEV_TIMEOUT_MS;
  const perBatch = Math.floor((stepTimeoutMs - SCORE_STEP_SLACK_MS) / 2) - hops;
  return Math.max(1, perBatch);
}

export const SCORE_CHAT_TIMEOUT_MS = scoreChatTimeoutMs();

async function scoreBatchWithChat(
  env: Env,
  batch: ScoreInput[]
): Promise<ScoreResult[]> {
  const prompt = scoreBatchPrompt(batch);
  try {
    const { content: raw, tokens } = await callAnyrouter(
      env,
      [{ role: "user", content: prompt }],
      {
        json: true,
        task: "score",
        timeoutMs: SCORE_CHAT_TIMEOUT_MS,
        maxSliceMs: SCORE_SLICE_MAX_MS,
        validate: (content) => {
          const p = parseJson<{ results?: unknown } | unknown[]>(content);
          return Array.isArray(p) || Array.isArray(p.results);
        },
      }
    );
    const parsed = parseJson<{ results?: unknown } | unknown[]>(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed.results;
    return sanitizeScoreResults(rows, batch, Math.ceil(tokens / batch.length));
  } catch (error) {
    (isProviderFailure(error) ? console.warn : console.error)(
      "scoreItems batch failed:",
      error
    );
    return [];
  }
}

async function scoreOneWithSystemOne(
  env: Env,
  item: ScoreInput,
  questions: ReturnType<typeof jevScoreQuestions>,
  model: string
): Promise<ScoreResult | null> {
  try {
    const jev = await callSystemOne(
      env,
      {
        i: item.i,
        title: item.title,
        summary: item.summary ?? "",
        source: item.source,
      },
      questions,
      "score",
      model,
      model === jevModelId(env)
        ? SCORE_JEV_TIMEOUT_MS
        : SCORE_DECISION_TIMEOUT_MS
    );
    if (!jev) return null;
    if (model !== jevModelId(env) && !servedByJev(jev)) {
      console.warn(
        `scoreItems ${model} answered by ${jev.upstreamModel || "unknown"} (${jev.upstreamProvider || "unknown"}); skipped`
      );
      return null;
    }
    const judgment = scoreJudgmentFromJev(
      jev.answers,
      CORE_CATEGORIES,
      BUILDER_CATEGORIES
    );
    if (!judgment) return null;
    const [row] = sanitizeScoreResults(
      [{ i: item.i, ...judgment }],
      [item],
      jev.inputTokens
    );
    return row ?? null;
  } catch (error) {
    console.error(`scoreItems ${model} item failed:`, error);
    return null;
  }
}

export async function scoreItems(
  env: Env,
  items: ScoreInput[]
): Promise<ScoreResult[]> {
  const batches = chunk(items, SCORE_BATCH_SIZE);
  const questions = isSystemOneConfigured(env)
    ? jevScoreQuestions(
        CORE_CATEGORIES,
        BUILDER_CATEGORIES,
        CATEGORY_DEFINITIONS,
        CATEGORY_RULE
      )
    : null;
  const decision = decisionModelId(env);
  const systemOneModels = questions
    ? [...(decision ? [decision] : []), jevModelId(env)]
    : [];
  const batchResults = await mapWithConcurrency(
    batches,
    SCORE_CONCURRENCY,
    async (batch) => {
      const rows: ScoreResult[] = [];
      try {
        let missing = batch;
        for (const model of systemOneModels) {
          if (!questions || missing.length === 0) break;
          const hopRows = (
            await Promise.all(
              missing.map((item) =>
                scoreOneWithSystemOne(env, item, questions, model)
              )
            )
          ).filter((row): row is ScoreResult => row !== null);
          rows.push(...hopRows);
          const covered = new Set(hopRows.map((row) => row.i));
          missing = missing.filter((item) => !covered.has(item.i));
        }
        if (missing.length === 0) return rows;
        const chatRows = await scoreBatchWithChat(env, missing);
        return [...rows, ...chatRows];
      } catch (error) {
        (isProviderFailure(error) ? console.warn : console.error)(
          "scoreItems batch failed:",
          error
        );
        return rows;
      }
    }
  );

  const rows = batchResults.flat();
  try {
    return await applyJevScoreReview(env, items, rows);
  } catch (error) {
    console.error("scoreItems review failed:", error);
    return rows;
  }
}

async function applyJevScoreReview(
  env: Env,
  items: ScoreInput[],
  rows: ScoreResult[]
): Promise<ScoreResult[]> {
  if ((env.JEV_PANEL_ENABLED ?? "").trim() === "") return rows;

  const byIndex = new Map<number, ScoreInput>(
    items.map((item) => [item.i, item])
  );
  const eligible = rows.filter((row) => byIndex.get(row.i)?.id !== undefined);
  if (eligible.length === 0) return rows;

  const panelItems: JevScoreItem[] = [];
  const relevanceById = new Map<string, number>();
  for (const row of eligible) {
    const item = byIndex.get(row.i);
    if (!item?.id) continue;
    panelItems.push({
      id: item.id,
      title: item.title,
      summary: item.summary,
      source: item.source,
    });
    relevanceById.set(item.id, row.relevance);
  }
  if (panelItems.length === 0) return rows;

  const { outcomes, configReason, configEnabled, failMode } =
    await reviewScoredItemsWithJevPanel(env, {
      items: panelItems,
      relevanceById,
      categoryOptions: CATEGORIES,
    });
  if (!configEnabled) return rows;

  const demoted = [...outcomes.values()].filter(
    (outcome) =>
      outcome.kind === "demoted" ||
      outcome.kind === "opposed" ||
      outcome.kind === "degraded_closed"
  ).length;
  console.log(
    `jev panel enabled (fail mode ${failMode}): ${outcomes.size} reviewed, ` +
      `${demoted} demoted` +
      (configReason ? `, config: ${configReason}` : "")
  );

  const appliedById = new Map(outcomes);
  return rows.map((row) => {
    const item = byIndex.get(row.i);
    if (!item?.id) return row;
    const outcome = appliedById.get(item.id);
    if (!outcome) return row;
    return {
      ...row,
      relevance: jevPanelRelevance(row.relevance, outcome),
      category: outcome.category ?? row.category,
      jevReview: outcome,
    };
  });
}
