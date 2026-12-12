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
  callSystemOne,
  decisionModelId,
  isSystemOneConfigured,
  jevModelId,
  jevScoreQuestions,
  scoreJudgmentFromJev,
  servedByJev,
} from "../systemone.js";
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

/** 15-item score JSON routinely misses a 25s hang-cap (0 tokens, 100%
 *  fail). 5 titles still fill a batch and finish inside SCORE_SLICE_MAX. */
export const SCORE_BATCH_SIZE = 5;
export const SCORE_CONCURRENCY = 3;
export interface ScoreInput {
  i: number;
  title: string;
  summary?: string;
  source: string;
  /** The persisted `items.id` this score will decide on. Callers that pass it
   *  opt the row into the JEV panel; without it the panel has no decision
   *  identity to key idempotency to and skips the item. */
  id?: string;
}

/** Scoring rubric sent to the model. Quality must prefer named, source-backed writing over thin duplicates. */
export function scoreBatchPrompt(batch: ScoreInput[]): string {
  return `You are scoring AI/tech news items for relevance, importance, and source-backed quality.
For each item, return relevance (0-1, is this genuinely AI/tech news), importance (1-10), quality (0-10), category (exactly one from the list below), and tags — 3 to 6 topic labels per item.
In scope, even when the name is new and not in the tag list: a model release, a new kind of model (language, world, video, speech, open weights, mixture-of-experts), and a new AI lab. An unfamiliar name is not a reason to lower relevance.

Categories (pick the most specific one that fits):
${CATEGORIES.map((name) => `- ${name}: ${CATEGORY_DEFINITIONS[name]}.`).join("\n")}
${CATEGORY_RULE}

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

Respond with strict JSON only: {"results":[{"i":0,"relevance":0.9,"importance":7,"quality":8,"category":"Models","tags":["anthropic","claude","multi-agent","open-source"]}]}`;
}

export interface ScoreResult {
  i: number;
  relevance: number;
  importance: number;
  quality: number;
  category: string;
  tags: string[];
  /** This batch's total token usage, attributed evenly across the batch's
   * requested items (not just the ones the model actually returned). */
  tokens: number;
  /** Present only when the JEV panel is enabled and ran. Absent on the default
   * path, so the row shape is unchanged while the panel is off. Carries the
   * reason for whatever the panel did or did not do. */
  jevReview?: JevScoreReviewOutcome;
}

const CATEGORY_BY_LOWER = new Map<string, string>(
  CATEGORIES.map((c) => [c.toLowerCase(), c])
);

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Canonicalize one model-emitted tag to lowercase-kebab-case; null when the
 * result is empty or unreasonably long (small models occasionally emit whole
 * sentences as a "tag"). */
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

/** A finite number, or a numeric string. `Number(null)` and `Number("")` are 0,
 *  which would pass as a real score; here they are `null`. */
function strictNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Validate one score batch against what was actually asked. Small models on
 * the fallback chain get every part of this wrong in practice: numbers as
 * strings, scores out of range, categories in the wrong case or off-enum,
 * tags with spaces/underscores, hallucinated or duplicate `i`. Coerce and
 * clamp what's salvageable; drop entries whose identity (`i`) or scores are
 * unusable — a dropped entry behaves exactly like an item the model skipped.
 */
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
      tokens: tokensPerItem,
    });
  }
  return out;
}

/** Decision router hop cap. Router-to-Jev answers took ~9s in probes. */
export const SCORE_DECISION_TIMEOUT_MS = 15_000;
/** Jev hop cap. Passed explicitly so it cannot drift from `callSystemOne`'s
 * default and from the score-step budget below. */
export const SCORE_JEV_TIMEOUT_MS = 30_000;
/** Left after the last call so the step can return. A budget equal to
 * `LLM_STEP` is killed on the way out and the return is lost. */
const SCORE_STEP_SLACK_MS = 1_000;

/** Workflow `timeout` strings are `"<n> minutes"` (also seconds or hours). */
function workflowTimeoutMs(timeout: string): number {
  const amount = Number.parseInt(timeout, 10);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (/\bseconds?\b/i.test(timeout)) return amount * 1_000;
  if (/\bhours?\b/i.test(timeout)) return amount * 3_600_000;
  return amount * 60_000;
}

/** Chat-chain budget for one score batch. Two batches — decision, then Jev,
 * then this — stay strictly inside `LLM_STEP`. Do not raise that step. */
export function scoreChatTimeoutMs(
  stepTimeoutMs = workflowTimeoutMs(LLM_STEP.timeout)
): number {
  const hops = SCORE_DECISION_TIMEOUT_MS + SCORE_JEV_TIMEOUT_MS;
  const perBatch = Math.floor((stepTimeoutMs - SCORE_STEP_SLACK_MS) / 2) - hops;
  return Math.max(1, perBatch);
}

export const SCORE_CHAT_TIMEOUT_MS = scoreChatTimeoutMs();

/** Chat-completions rubric. Backup for items no System One hop judged. */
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
        // Omitting this uses the 120s request default. Two batches of
        // decision + Jev + that default are ~330s and outlive LLM_STEP.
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

/** One System One call per item on `model`. A miss (transport, bad
 * answers) returns null so that item moves to the next hop. Tokens are that
 * call's input tokens — System One output is free and uncounted. */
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
    // A router hop can land on a non-Jev decider (GLiNER answers score
    // questions with a bare index, e.g. importance 1 for a frontier launch).
    // Only Jev's score scale is calibrated; anything else moves on.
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
  // System One hops in order: the decision router, then Jev. Each item a
  // hop misses moves to the next; whatever is left goes to the chat rubric.
  const decision = decisionModelId(env);
  const systemOneModels = questions
    ? [...(decision ? [decision] : []), jevModelId(env)]
    : [];
  const batchResults = await mapWithConcurrency(
    batches,
    SCORE_CONCURRENCY,
    async (batch) => {
      // A throw here used to reject the whole wave, so a batch that had
      // already finished was dropped with the one that failed.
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

/**
 * Second-opinion pass over already-scored rows, off unless
 * `JEV_PANEL_ENABLED` is set. Kept out of `scoreItems` so the primary path
 * reads exactly as it did before the panel existed, and so the panel can never
 * be reached by accident.
 */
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
