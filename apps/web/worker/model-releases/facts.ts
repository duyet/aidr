/**
 * What one model-listing API says about one model, read straight from its
 * fields. Nothing here is inferred or generated: a value the API does not
 * give stays null. `hfmodels`, `hftrending` and `openrouter` attach it to
 * the item they emit, and `ingest/model-releases.ts` upserts it into
 * `model_releases` (ALGORITHM.md, "Model releases").
 */
import { normalizeArxivId } from "../../src/lib/paper.js";
import { benchmarkOfCardDataset } from "../model-benchmarks/registry.js";

export interface ModelReleaseFacts {
  /** `hf:<org>/<repo>` lowercased when the weights are on Hugging Face
   *  (OpenRouter names the repo in `hugging_face_id`), else
   *  `openrouter:<id>`. One key per model across both APIs. */
  key: string;
  /** Repo name (`Qwen4-35B-A3B`) or OpenRouter name without its provider. */
  name: string;
  org: string;
  /** Epoch seconds: Hugging Face `createdAt`, OpenRouter `created`. */
  releasedAt: number;
  weightsUrl: string | null;
  apiUrl: string | null;
  license: string | null;
  /** Hugging Face `safetensors.total`: every tensor, so it can differ from
   *  the size in the name. */
  params: number | null;
  contextTokens: number | null;
  /** USD per million tokens, from OpenRouter `pricing`. */
  priceInPerM: number | null;
  priceOutPerM: number | null;
  /** Hugging Face `pipeline_tag` or OpenRouter `architecture.modality`. */
  task: string | null;
  paperIds: string[];
  benchmarks: CardResult[];
  /** The lab's announcement or paper, from a history source; null from the
   *  listing APIs, whose own pages are `weightsUrl` and `apiUrl`. */
  sourceUrl: string | null;
  /** Whether weights are out, when a history source says so without a
   *  Hugging Face link; null when the source does not say. */
  openWeights: boolean | null;
  /** Another organization's model this one was trained from; null when the
   *  lab trained it itself (upstream). */
  baseModel: string | null;
  /** The history source marks the model notable. */
  notable: boolean;
  /** The listing's own description, clipped. Null when the listing states none. */
  description: string | null;
  /** A reasoning level the listing puts on the name. Null when it states none. */
  reasoning: ReasoningLevel | null;
}

/** Levels a listing states in a settings suffix. Not read from a description. */
export const REASONING_LEVELS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

const REASONING_WORD: Readonly<Record<string, ReasoningLevel>> = {
  none: "none",
  min: "minimal",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  "x-high": "xhigh",
  max: "max",
};

const DESCRIPTION_MAX = 240;

/** The listing's description, as one line, clipped at a word. Null when it
 *  states none or only a stub. Nothing is rewritten. */
export function statedDescription(value: unknown): string | null {
  const text = str(value).replace(/\s+/g, " ");
  if (text.length < 12) return null;
  if (text.length <= DESCRIPTION_MAX) return text;
  const cut = text.slice(0, DESCRIPTION_MAX + 1);
  const space = cut.lastIndexOf(" ");
  const clipped = (
    space > 160 ? cut.slice(0, space) : text.slice(0, DESCRIPTION_MAX)
  ).replace(/[.,;: ]+$/, "");
  return clipped.length >= 12 ? clipped : null;
}

/** The first reasoning level in a trailing settings suffix (`(High, Default
 *  Fallback)` is `high`). `Qwen3-Max` is not `max`: Max there is the product.
 *  `(Reasoning)` states no level. */
export function statedReasoning(name: string): ReasoningLevel | null {
  let current = name.trim();
  let found: ReasoningLevel | null = null;
  for (;;) {
    const match = SETTING_SUFFIX.exec(current);
    if (!match) return found;
    for (const part of match[0].replace(/[()]/g, "").split(",")) {
      const level = REASONING_WORD[part.trim().toLowerCase()];
      if (level && !found) found = level;
    }
    const next = current.replace(SETTING_SUFFIX, "").trim();
    if (!next || next === current) return found;
    current = next;
  }
}

/** One result a model card states for a benchmark in the registry
 *  (`{ "gpqa_diamond", 71.2 }`); results for other datasets are not kept. */
export interface CardResult {
  benchmark: string;
  value: number;
}

export type ModelKind = "open-weight" | "api";

export function modelKind(
  weightsUrl: string | null,
  openWeights: boolean | number | null = null
): ModelKind {
  return weightsUrl || openWeights ? "open-weight" : "api";
}

const HF_ID_RE = /^[\w.-]+\/[\w.-]+$/;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function positive(value: unknown): number | null {
  const n =
    typeof value === "number" ? value : Number(str(value) || Number.NaN);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function perMillion(value: unknown): number | null {
  const raw = str(value);
  if (!raw) return null;
  const price = Number(raw);
  return Number.isFinite(price) && price >= 0
    ? Number((price * 1_000_000).toFixed(4))
    : null;
}

/** Paper ids a model's Hugging Face tags cite (`arxiv:<id>`). */
export function paperIdsFromTags(tags: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const tag of tags) {
    if (!tag.startsWith("arxiv:")) continue;
    const id = normalizeArxivId(tag.slice(6));
    if (id) ids.add(id);
  }
  return [...ids];
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(rec) : [];
}

function finite(value: unknown): number | null {
  const n =
    typeof value === "number" ? value : Number(str(value) || Number.NaN);
  return Number.isFinite(n) ? n : null;
}

/**
 * A card's `model-index` results for the benchmarks in the registry. The
 * first metric a card lists for a benchmark wins. A percentage must lie in
 * 0-100, and one above 0 and up to 1 is left out: a card does not say
 * whether it is a fraction or a percentage, and nothing here guesses.
 */
export function hfBenchmarks(card: Record<string, unknown>): CardResult[] {
  const out = new Map<string, CardResult>();
  for (const entry of list(card["model-index"])) {
    for (const result of list(entry.results)) {
      const set = rec(result.dataset);
      const def =
        benchmarkOfCardDataset(str(set.name)) ??
        benchmarkOfCardDataset(str(set.type));
      if (!def || out.has(def.id)) continue;
      for (const m of list(result.metrics)) {
        const value = finite(m.value);
        if (value === null || value < 0) continue;
        if (def.unit === "pct" && (value > 100 || (value > 0 && value <= 1)))
          continue;
        out.set(def.id, { benchmark: def.id, value });
        break;
      }
    }
  }
  return [...out.values()];
}

export function hfReleaseKey(hfId: string): string {
  return `hf:${hfId.toLowerCase()}`;
}

/** `license:apache-2.0` tag or `cardData.license`; `other` gives way to
 *  the card's `license_name`. */
function hfLicense(
  card: Record<string, unknown>,
  tags: readonly string[]
): string | null {
  const fromCard = str(card.license);
  const fromTag =
    tags.find((tag) => tag.startsWith("license:"))?.slice(8) ?? "";
  const license = fromCard || fromTag;
  if (license === "other") return str(card.license_name) || license;
  return license || null;
}

/** A fine-tune of another organization's model that keeps that model's
 *  name (`jesdga/Qwen4-35B-A3B-Basalt` from `Qwen/Qwen4-35B-A3B`) is a
 *  variant of that release, not a new one. A fine-tune with a name of its
 *  own (`LumineResearch/Lumine2` from `Qwen/Qwen3.5-9B`) stays. */
function isRenamedFinetune(id: string, tags: readonly string[]): boolean {
  const [org, repo] = id.toLowerCase().split("/");
  return tags.some((tag) => {
    if (!tag.startsWith("base_model:finetune:")) return false;
    const [baseOrg, baseRepo] = tag.slice(20).toLowerCase().split("/");
    return baseOrg !== org && Boolean(baseRepo) && repo.includes(baseRepo);
  });
}

/** The other organization's model a repo was fine-tuned from
 *  (`base_model:finetune:<org>/<repo>`), or null when the base is the
 *  repo's own organization's or the repo names none. */
function hfBaseModel(id: string, tags: readonly string[]): string | null {
  const org = id.slice(0, id.indexOf("/")).toLowerCase();
  for (const tag of tags) {
    if (!tag.startsWith("base_model:finetune:")) continue;
    const base = tag.slice(20);
    if (
      HF_ID_RE.test(base) &&
      base.slice(0, base.indexOf("/")).toLowerCase() !== org
    )
      return base;
  }
  return null;
}

/** Facts for one entry of `huggingface.co/api/models` requested with
 *  `HF_MODEL_EXPAND`. Null when the entry has no usable id or date, or is a
 *  renamed fine-tune of another organization's model. */
export function hfReleaseFacts(
  entry: Record<string, unknown>,
  tags: readonly string[]
): ModelReleaseFacts | null {
  const id = str(entry.id);
  const createdMs = Date.parse(str(entry.createdAt));
  if (!HF_ID_RE.test(id) || !Number.isFinite(createdMs)) return null;
  if (isRenamedFinetune(id, tags)) return null;
  const card = rec(entry.cardData);
  return {
    key: hfReleaseKey(id),
    name: id.slice(id.indexOf("/") + 1),
    org: id.slice(0, id.indexOf("/")),
    releasedAt: Math.floor(createdMs / 1000),
    weightsUrl: `https://huggingface.co/${id}`,
    apiUrl: null,
    license: hfLicense(card, tags),
    params: positive(rec(entry.safetensors).total),
    contextTokens: null,
    priceInPerM: null,
    priceOutPerM: null,
    task: str(entry.pipeline_tag) || null,
    paperIds: paperIdsFromTags(tags),
    benchmarks: hfBenchmarks(card),
    sourceUrl: null,
    openWeights: null,
    baseModel: hfBaseModel(id, tags),
    notable: false,
    description: null,
    reasoning: null,
  };
}

/** Fields the Hugging Face list API returns only when asked: `expand[]`
 *  replaces the default field set, so every field an adapter reads is here. */
export const HF_MODEL_EXPAND = [
  "createdAt",
  "tags",
  "pipeline_tag",
  "library_name",
  "private",
  "likes",
  "downloads",
  "trendingScore",
  "safetensors",
  "cardData",
]
  .map((field) => `&expand[]=${field}`)
  .join("");

/** Facts for one entry of `openrouter.ai/api/v1/models`. An open model
 *  whose `hugging_face_id` names its repo shares the Hugging Face key. */
export function openRouterReleaseFacts(
  entry: Record<string, unknown>
): ModelReleaseFacts | null {
  const id = str(entry.id);
  const fullName = str(entry.name);
  const created = Number(entry.created);
  if (!id || !fullName || id.includes(":") || id.startsWith("~")) return null;
  if (!Number.isFinite(created) || created <= 0) return null;
  const hfId = str(entry.hugging_face_id);
  const onHf = HF_ID_RE.test(hfId);
  const colon = fullName.indexOf(": ");
  const provider = colon > 0 ? fullName.slice(0, colon) : "";
  const pricing = rec(entry.pricing);
  return {
    key: onHf ? hfReleaseKey(hfId) : `openrouter:${id}`,
    name: onHf
      ? hfId.slice(hfId.indexOf("/") + 1)
      : colon > 0
        ? fullName.slice(colon + 2)
        : fullName,
    org: onHf
      ? hfId.slice(0, hfId.indexOf("/"))
      : provider || id.slice(0, id.indexOf("/")) || id,
    releasedAt: Math.floor(created),
    weightsUrl: onHf ? `https://huggingface.co/${hfId}` : null,
    apiUrl: `https://openrouter.ai/${id}`,
    license: null,
    params: null,
    contextTokens: positive(entry.context_length),
    priceInPerM: perMillion(pricing.prompt),
    priceOutPerM: perMillion(pricing.completion),
    task: str(rec(entry.architecture).modality) || null,
    paperIds: [],
    benchmarks: [],
    sourceUrl: null,
    openWeights: null,
    baseModel: null,
    notable: false,
    description: statedDescription(entry.description),
    reasoning: statedReasoning(fullName),
  };
}

/** A rolling alias (`minimax-latest`) or a router (`arena-auto`, and all of
 *  AnyRouter's `anyrouter/` and `openrouter/` ids), not a model of its own. */
const ALIAS_OR_ROUTER_ID =
  /^(?:anyrouter|openrouter)\/|[-/]latest$|[-/]auto(?:-|$)/;

/** Facts for one AnyRouter catalog entry. The body matches OpenRouter's.
 *  Its prices are not read (ALGORITHM.md, "Context window and price"): they
 *  are per 1M tokens, not per token, and carry AnyRouter's margin. The
 *  `model-specs` step fills the price when OpenRouter lists the model.
 *  A Hugging Face repo keeps that key. Anything else is `anyrouter:<id>`,
 *  so a model only AnyRouter lists is still one row. Null for an alias or a
 *  router. */
export function anyRouterReleaseFacts(
  entry: Record<string, unknown>
): ModelReleaseFacts | null {
  if (entry.alias === true || ALIAS_OR_ROUTER_ID.test(str(entry.id)))
    return null;
  const facts = openRouterReleaseFacts(entry);
  if (!facts) return null;
  const id = str(entry.id);
  return {
    ...facts,
    priceInPerM: null,
    priceOutPerM: null,
    key: facts.key.startsWith("hf:") ? facts.key : `anyrouter:${id}`,
    // The entry came from AnyRouter's catalog, so its link is AnyRouter's
    // even when the model is also on Hugging Face.
    apiUrl: `https://anyrouter.dev/models/${id}`,
  };
}

/** A size (`35B`, `A3B`, `8x7B`, `E4B`) or a build word ends the family. */
const FAMILY_STOP =
  /^(?:\d+(?:\.\d+)?[bmkt]|a\d+(?:\.\d+)?b|e\d+b|\d+x\d+(?:\.\d+)?b|instruct|base|chat|it|thinking|reasoning|preview|exp|experimental)$/i;

/** A reasoning effort, the reasoning mode, or what a run falls back to. */
const SETTING_WORD =
  "(?:high|low|medium|min|minimal|max|xhigh|x-high|none|persistent|(?:non-)?reasoning|[^(),]*\\bfallback)";

/**
 * A trailing parenthesis that holds only reasoning or listing settings
 * (`(High, Default Fallback)`), so not a different model. `(Pro)` and
 * `(Flash)` stay: they name a model. So does a parenthesis that mixes in
 * anything else (`(Daybreak Blue, max)`). `Qwen3-Max` stays too: `Max` there
 * is the product, not `(Max)`.
 */
const SETTING_SUFFIX = new RegExp(
  `\\s*\\(${SETTING_WORD}(?:\\s*,\\s*${SETTING_WORD})*\\)\\s*$`,
  "i"
);

/** `GPT-6.3 Astra (High)` and `(Low)` are `GPT-6.3 Astra`. A size is kept. */
export function stripSettingSuffix(name: string): string {
  let current = name.trim();
  for (;;) {
    const next = current.replace(SETTING_SUFFIX, "").trim();
    if (!next || next === current) return current;
    current = next;
  }
}

/** The name to show when two listings are the same model. A bare name beats a
 *  settings suffix, and a spaced name beats a hyphenated spelling. */
export function preferredModelName(current: string, next: string): string {
  const a = stripSettingSuffix(current);
  const b = stripSettingSuffix(next);
  const aBare = a === current.trim();
  const bBare = b === next.trim();
  if (!aBare && bBare) return a.includes(" ") ? a : b;
  if (aBare && !bBare) return b.includes(" ") ? b : a;
  if (a.includes(" ") && !b.includes(" ")) return a;
  if (b.includes(" ") && !a.includes(" ")) return b;
  return a.length <= b.length ? a : b;
}

/**
 * The family a model belongs to, read from its name: the words before the
 * first size or build word. `Qwen4-35B-A3B` and `Qwen4 35B A3B` are both
 * `Qwen4`, `gemma-4-27b-it` is `gemma-4`. A settings suffix is dropped first,
 * so `GPT-6.3 Astra (High)` is `GPT-6.3 Astra`. A name with no such word is
 * its own family.
 */
export function modelFamily(name: string): string {
  const base = stripSettingSuffix(name);
  const words = base.split(/([-_ ]+)/);
  let end = words.length;
  for (let i = 2; i < words.length; i += 2) {
    if (FAMILY_STOP.test(words[i])) {
      end = i - 1;
      break;
    }
  }
  return words.slice(0, end).join("") || base;
}

/** Closed set the Models list badges and filters. Not Open Weight vs API. */
export const MODEL_TASK_KINDS = [
  "llm",
  "decision",
  "tts",
  "stt",
  "audio",
  "image",
  "video",
] as const;
export type ModelTaskKind = (typeof MODEL_TASK_KINDS)[number];

function saysWord(value: string, word: string): boolean {
  return new RegExp(`(?:^|[^a-z0-9])${word}(?:[^a-z0-9]|$)`, "i").test(value);
}

/**
 * The kind `task` states. `text` (and a text output) is `llm`. `audio`,
 * `tts`, `stt`, `image` and `video` count when the task says them: an
 * OpenRouter modality uses what it produces (`text+image->text` is an LLM,
 * `text->image` is image, `text->audio` is tts, `audio->text` is stt).
 * `decision` only when the task or the model name says decision. Empty or
 * unknown is null: nothing is invented, and a description is not read.
 */
export function modelTaskKind(
  task: string | null | undefined,
  name = ""
): ModelTaskKind | null {
  if (
    saysWord(name, "decision") ||
    (task != null && saysWord(task, "decision"))
  )
    return "decision";
  const value = task?.trim().toLowerCase() ?? "";
  if (!value) return null;
  const arrow = value.indexOf("->");
  if (arrow >= 0) {
    const input = value.slice(0, arrow);
    const output = value.slice(arrow + 2);
    const outAudio = output.includes("audio");
    const outText = output.includes("text");
    const inAudio = input.includes("audio");
    const inText = input.includes("text");
    if (output.includes("video")) return "video";
    if (output.includes("image")) return "image";
    if (outAudio && !outText && inText && !inAudio) return "tts";
    if (outText && inAudio && !inText) return "stt";
    if (outAudio) return "audio";
    if (outText) return "llm";
    return null;
  }
  if (saysWord(value, "tts") || value.includes("text-to-speech")) return "tts";
  if (
    saysWord(value, "stt") ||
    value.includes("speech-to-text") ||
    value.includes("automatic-speech-recognition")
  )
    return "stt";
  if (value.includes("audio")) return "audio";
  if (
    value.includes("-to-text") ||
    value.includes("text-generation") ||
    value.includes("text2text") ||
    value === "text" ||
    value === "conversational"
  )
    return "llm";
  if (value.includes("image")) return "image";
  if (value.includes("video")) return "video";
  if (value.includes("text")) return "llm";
  return null;
}

const TASK_LOWER = "lower(ifnull(task, ''))";
const INPUT = `substr(${TASK_LOWER}, 1, instr(${TASK_LOWER}, '->') - 1)`;
const OUTPUT = `substr(${TASK_LOWER}, instr(${TASK_LOWER}, '->') + 2)`;

function decisionLike(expr: string): string {
  return `(' ' || replace(replace(replace(replace(${expr}, '-', ' '), '_', ' '), '(', ' '), ')', ' ') || ' ') LIKE '% decision %'`;
}

/**
 * The same mapping as `modelTaskKind`, for the Models filter's WHERE.
 * `name` and `task` are columns of `model_releases`.
 */
export const TASK_KIND_SQL = `CASE
  WHEN ${decisionLike("lower(name)")} OR ${decisionLike(TASK_LOWER)} THEN 'decision'
  WHEN task IS NULL OR trim(task) = '' THEN NULL
  WHEN instr(${TASK_LOWER}, '->') > 0 THEN CASE
    WHEN ${OUTPUT} LIKE '%video%' THEN 'video'
    WHEN ${OUTPUT} LIKE '%image%' THEN 'image'
    WHEN ${OUTPUT} LIKE '%audio%' AND ${OUTPUT} NOT LIKE '%text%' AND ${INPUT} LIKE '%text%' AND ${INPUT} NOT LIKE '%audio%' THEN 'tts'
    WHEN ${OUTPUT} LIKE '%text%' AND ${INPUT} LIKE '%audio%' AND ${INPUT} NOT LIKE '%text%' THEN 'stt'
    WHEN ${OUTPUT} LIKE '%audio%' THEN 'audio'
    WHEN ${OUTPUT} LIKE '%text%' THEN 'llm'
    ELSE NULL
  END
  WHEN ${TASK_LOWER} LIKE '%text-to-speech%' OR ${TASK_LOWER} = 'tts' OR (' ' || replace(replace(${TASK_LOWER}, '-', ' '), '_', ' ') || ' ') LIKE '% tts %' THEN 'tts'
  WHEN ${TASK_LOWER} LIKE '%speech-to-text%' OR ${TASK_LOWER} LIKE '%automatic-speech-recognition%' OR ${TASK_LOWER} = 'stt' OR (' ' || replace(replace(${TASK_LOWER}, '-', ' '), '_', ' ') || ' ') LIKE '% stt %' THEN 'stt'
  WHEN ${TASK_LOWER} LIKE '%audio%' THEN 'audio'
  WHEN ${TASK_LOWER} LIKE '%-to-text%' OR ${TASK_LOWER} LIKE '%text-generation%' OR ${TASK_LOWER} LIKE '%text2text%' OR ${TASK_LOWER} = 'text' OR ${TASK_LOWER} = 'conversational' THEN 'llm'
  WHEN ${TASK_LOWER} LIKE '%image%' THEN 'image'
  WHEN ${TASK_LOWER} LIKE '%video%' THEN 'video'
  WHEN ${TASK_LOWER} LIKE '%text%' THEN 'llm'
  ELSE NULL
END`;
