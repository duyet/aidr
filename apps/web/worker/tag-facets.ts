import {
  INTEREST_IDS,
  type InterestId,
  matchesInterest,
} from "../src/lib/interests.js";
import {
  type Audience,
  ENTITIES,
  type EntityId,
  type FacetTag,
  type Kind,
  type Modality,
  normalizeFacetValue,
  type Region,
} from "../src/lib/tag-facets.js";
import type { LabSlug } from "./model-releases/logos.js";

/** The model-release registry's lab slugs, as entity ids. */
export const LAB_ENTITY: Readonly<Record<LabSlug, EntityId>> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "google",
  meta: "meta",
  mistral: "mistral",
  xai: "xai",
  deepseek: "deepseek",
  qwen: "alibaba",
  microsoft: "microsoft",
  nvidia: "nvidia",
  cohere: "cohere",
  moonshotai: "moonshotai",
  zai: "zhipu",
  minimax: "minimax",
  bytedance: "bytedance",
  tencent: "tencent",
  apple: "apple",
  thinkingmachines: "thinking-machines",
  amazon: "amazon",
  ai21: "ai21",
  reka: "reka",
  ibm: "ibm",
  stability: "stability",
  blackforestlabs: "black-forest-labs",
};

/**
 * How a headline names each entity. Case-sensitive unless the name cannot
 * be a common word, so "intel" (intelligence) and "cohere" (the verb) stay
 * out. Every id in `ENTITIES` has a pattern; a test checks it.
 */
export const ENTITY_PATTERNS: Readonly<Record<EntityId, RegExp>> = {
  openai: /\bOpenAI\b/i,
  anthropic: /\bAnthropic\b/i,
  google: /\b(Google|DeepMind|Alphabet)\b/,
  meta: /\bMeta\b(?!-)/,
  mistral: /\bMistral\b/,
  xai: /\bxAI\b/,
  deepseek: /\bDeepSeek\b/i,
  microsoft: /\bMicrosoft\b/i,
  nvidia: /\bNvidia\b/i,
  cohere: /\bCohere\b/,
  moonshotai: /\bMoonshot(?: AI)?\b/,
  zhipu: /\b(Zhipu|Z\.ai)\b/i,
  minimax: /\bMiniMax\b/i,
  bytedance: /\bByteDance\b/i,
  tencent: /\bTencent\b/i,
  alibaba: /\bAlibaba\b/i,
  apple: /\bApple\b/,
  "thinking-machines": /\bThinking Machines\b/,
  amazon: /\b(Amazon|AWS)\b/,
  ai21: /\bAI21\b/,
  reka: /\bReka\b/,
  ibm: /\bIBM\b/,
  stability: /\bStability AI\b/i,
  "black-forest-labs": /\bBlack Forest Labs\b/i,
  huggingface: /\bHugging ?Face\b/i,
  perplexity: /\bPerplexity\b/,
  "safe-superintelligence": /\b(Safe Superintelligence|SSI)\b/,
  baidu: /\bBaidu\b/i,
  xiaomi: /\bXiaomi\b/i,
  stepfun: /\bStepFun\b/i,
  "sakana-ai": /\bSakana\b/,
  elevenlabs: /\bElevenLabs\b/i,
  runway: /\bRunway(?= (ML|Gen|AI)\b|['’]s\b)/,
  amd: /\bAMD\b/,
  intel: /\bIntel\b/,
  tsmc: /\bTSMC\b/,
  broadcom: /\bBroadcom\b/i,
  qualcomm: /\bQualcomm\b/i,
  micron: /\bMicron\b/,
  "sk-hynix": /\b(SK )?Hynix\b/i,
  samsung: /\bSamsung\b/i,
  asml: /\bASML\b/,
  arm: /\bArm(?= Holdings\b|['’]s\b| (chips?|CPUs?|architecture)\b)/,
  cerebras: /\bCerebras\b/i,
  groq: /\bGroq\b/,
  coreweave: /\bCoreWeave\b/i,
  nebius: /\bNebius\b/i,
  oracle: /\bOracle\b/,
  softbank: /\bSoftBank\b/i,
  salesforce: /\bSalesforce\b/i,
  databricks: /\bDatabricks\b/i,
  snowflake: /\bSnowflake\b/,
  palantir: /\bPalantir\b/i,
  cloudflare: /\bCloudflare\b/i,
  github: /\bGitHub\b/i,
  tesla: /\bTesla\b/,
  spacex: /\bSpaceX\b/i,
  waymo: /\bWaymo\b/i,
  huawei: /\bHuawei\b/i,
  scale: /\bScale AI\b/,
  gpt: /\bGPT\b/,
  sora: /\bSora\b/,
  claude: /\bClaude\b(?! Code\b)/,
  gemini: /\bGemini\b/,
  gemma: /\bGemma\b/,
  veo: /\bVeo\b/,
  llama: /\bL[Ll]a[Mm][Aa]\b/,
  grok: /\bGrok\b/,
  qwen: /\b(Qwen|QwQ)/,
  kimi: /\bKimi\b/,
  glm: /\bGLM-?\d/,
  nemotron: /\bNemotron\b/i,
  phi: /\bPhi-\d/,
  granite: /\bGranite[- ]\d/,
  flux: /\bFLUX\b/,
  ernie: /\bERNIE\b/,
  chatgpt: /\bChatGPT\b/i,
  codex: /\bCodex\b/,
  "claude-code": /\bClaude Code\b/,
  copilot: /\bCopilot\b/,
  cursor: /\bCursor\b(?= (AI|IDE|editor|agent)\b|['’]s\b)|\bAnysphere\b/,
  windsurf: /\bWindsurf\b/,
  vllm: /\bvLLM\b/i,
  ollama: /\bOllama\b/i,
  langchain: /\bLang(Chain|Graph|Smith)\b/i,
  mcp: /\bMCP\b|\bModel Context Protocol\b/i,
  "sam-altman": /\bAltman\b/,
  "dario-amodei": /\bAmodei\b/,
  "demis-hassabis": /\bHassabis\b/,
  "elon-musk": /\bMusk\b/,
  "jensen-huang": /\bJensen\b/,
  "mark-zuckerberg": /\bZuckerberg\b/,
  "satya-nadella": /\bNadella\b/,
  "sundar-pichai": /\bPichai\b/,
  "ilya-sutskever": /\bSutskever\b/,
  "yann-lecun": /\bLeCun\b/,
  "donald-trump": /\bTrump\b/,
};

const ENTITY_ORDER = Object.keys(ENTITY_PATTERNS) as EntityId[];

/** First match wins, so the more specific kind is listed first. */
const KIND_RULES: readonly (readonly [Kind, RegExp])[] = [
  [
    "incident",
    /\b(outages?|went down|is down|breach(es|ed)?|hack(ed|ers?)?|leak(s|ed)?|vulnerabilit(y|ies)|exploit(s|ed)?|jailbreak(s|ed)?|wiped|deleted (the |its |a )?(production )?database)\b|sự cố/i,
  ],
  [
    "people",
    /\b(hires?|hired|poach(es|ed)?|appoint(s|ed)?|steps? down|resign(s|ed|ation)?|departs?|departure|joins (as|to lead)|names? (new )?(CEO|CTO|chief))\b|\bnames? [^;]{0,60}\bas (its |the )?(new )?(CEO|CTO|CFO|chief|president|head)\b/i,
  ],
  [
    "funding",
    /\b(rais(es|ed|ing) \$|funding round|seed round|Series [A-H]\b|valuation|valued at|acquir(es|ed|ing)|acquisition|to buy|buys|merger|IPO)\b|gọi vốn|thâu tóm/i,
  ],
  ["benchmark", /\b(benchmarks?|leaderboards?|SWE-bench|ARC-AGI)\b/i],
  [
    "tutorial",
    /^(how to|how I|a guide to|guide:)|\b(tutorial|step[- ]by[- ]step|walkthrough|cookbook)\b/i,
  ],
  [
    "opinion",
    /^(why|the case (for|against)|in defense of|against)\b|\b(opinion|essay|op-ed|I think|my take)\b/i,
  ],
  [
    "open-source",
    /\bopen[- ]sourc(es?|ed|ing)\b|\bopen[- ]weights?\b|mã nguồn mở/i,
  ],
  [
    "release",
    /\b(launch(es|ed)?|releas(es|ed)|unveil(s|ed)?|introduc(es|ed|ing)|debut(s|ed)?|rolls? out|rolled out|now available|ships|goes GA|generally available)\b|ra mắt/i,
  ],
];

const CATEGORY_KIND: Readonly<Record<string, Kind>> = {
  Funding: "funding",
  Regulation: "policy",
  Research: "research",
  "Open Source": "open-source",
};

const PAPER_SOURCE_IDS: ReadonlySet<string> = new Set([
  "arxiv-research",
  "hf-papers",
]);

const RELEASE_SOURCE_IDS = /^release-|^hfmodels|^hf-models|^githubreleases/;

const MODALITY_RULES: readonly (readonly [Modality, RegExp])[] = [
  [
    "image",
    /\b(images?|text-to-image|image generat\w+|photos?|diffusion|Midjourney|Imagen|Seedream|Nano Banana|FLUX)\b/i,
  ],
  [
    "video",
    /\b(videos?|text-to-video|Sora|Veo|Kling|Seedance|Runway Gen|Hailuo)\b/i,
  ],
  [
    "audio",
    /\b(voice|speech|audio|text-to-speech|TTS|music|podcasts?|transcri\w+|Suno|ElevenLabs)\b|giọng nói/i,
  ],
  [
    "code",
    /\b(coding|code(?![- ]switch)|coder|programming|programmers?|developers?|IDE|SWE-bench|Codex|Copilot|Claude Code|Cursor|compiler|GitHub)\b|lập trình/i,
  ],
  [
    "agents",
    /\b(agents?|agentic|MCP|computer use|computer-use|multi-agent|autonomous assistant)\b/i,
  ],
  [
    "robotics",
    /\b(robots?|robotics?|humanoids?|embodied|self-driving|robotaxis?|drones?)\b/i,
  ],
];

const CATEGORY_AUDIENCE: Readonly<Record<string, Audience>> = {
  Tools: "builder",
  Frameworks: "builder",
  Data: "builder",
  "Open Source": "builder",
  Infra: "builder",
  Research: "researcher",
  Funding: "business",
  Industry: "business",
};

const KIND_AUDIENCE: Readonly<Partial<Record<Kind, Audience>>> = {
  tutorial: "builder",
  "open-source": "builder",
  research: "researcher",
  benchmark: "researcher",
  funding: "business",
};

const REGION_RULES: readonly (readonly [Region, RegExp])[] = [
  [
    "us",
    /\b(U\.S\.|US|USA|United States|American|Americans|Congress|Senate|White House|Pentagon|FTC|California|Washington)\b|\bMỹ\b/,
  ],
  ["china", /\b(China|Chinese|Beijing|Shenzhen)\b|Trung Quốc/],
  ["eu", /\b(EU|European|Europe|Brussels|AI Act)\b|Châu Âu/],
  ["uk", /\b(UK|U\.K\.|Britain|British|London)\b/],
  ["japan", /\b(Japan|Japanese|Tokyo)\b|Nhật Bản/],
  ["korea", /\b(South Korea|Korea|Korean|Seoul)\b|Hàn Quốc/],
  ["india", /\b(India|Indian|Bengaluru|New Delhi)\b|Ấn Độ/],
  ["taiwan", /\b(Taiwan|Taiwanese|Taipei)\b|Đài Loan/],
  ["vietnam", /\b(Vietnam|Vietnamese|Hanoi)\b|Việt Nam/],
  [
    "middle-east",
    /\b(Saudi|UAE|Emirati|Abu Dhabi|Dubai|Qatar|Israel|Israeli|Iran|Iranian)\b/,
  ],
  ["russia", /\b(Russia|Russian|Kremlin|Moscow)\b/],
  ["canada", /\b(Canada|Canadian|Toronto)\b/],
];

export const MAX_ENTITIES = 4;
export const MAX_MODALITIES = 3;
export const MAX_AUDIENCES = 2;
export const MAX_REGIONS = 2;
/** A scorer answer below this probability is not stored. */
export const SCORER_MIN_CONFIDENCE = 0.5;

export interface ScorerFacet {
  value: string;
  p: number;
}

export interface ScorerFacets {
  kind?: ScorerFacet;
  modality?: ScorerFacet;
  audience?: ScorerFacet;
}

export interface FacetInput {
  title: string;
  sourceId: string;
  url: string;
  category: string | null;
  /** The canonical labels stored in `items.tags`. */
  labels: readonly string[];
  scorer?: ScorerFacets;
}

function rule(facet: FacetTag["facet"], value: string): FacetTag {
  return { facet, value, source: "rule", confidence: 1 };
}

export function entityTags(
  title: string,
  labels: readonly string[]
): FacetTag[] {
  const out = new Map<string, FacetTag>();
  const add = (value: string, source: FacetTag["source"]) => {
    if (!out.has(value))
      out.set(value, { facet: "entity", value, source, confidence: 1 });
  };
  for (const id of ENTITY_ORDER) {
    if (!ENTITY_PATTERNS[id].test(title)) continue;
    add(id, "registry");
    const owner = (ENTITIES[id] as { owner?: string }).owner;
    if (owner) add(owner, "registry");
  }
  for (const label of labels) {
    const id = normalizeFacetValue("entity", label);
    if (id) add(id, "scorer");
  }
  return [...out.values()].slice(0, MAX_ENTITIES);
}

export function ruleKind(
  input: Pick<FacetInput, "title" | "sourceId" | "category">
): Kind | null {
  for (const [kind, words] of KIND_RULES) {
    if (kind === "release") continue;
    if (words.test(input.title)) return kind;
  }
  if (PAPER_SOURCE_IDS.has(input.sourceId)) return "research";
  if (RELEASE_SOURCE_IDS.test(input.sourceId)) return "release";
  const byCategory = input.category ? CATEGORY_KIND[input.category] : undefined;
  if (byCategory) return byCategory;
  for (const [kind, words] of KIND_RULES) {
    if (kind === "release" && words.test(input.title)) return kind;
  }
  return null;
}

function scorerTag(
  facet: "kind" | "modality" | "audience",
  answer: ScorerFacet | undefined
): FacetTag | null {
  if (!answer || !(answer.p >= SCORER_MIN_CONFIDENCE)) return null;
  const value = normalizeFacetValue(facet, answer.value);
  if (!value) return null;
  return { facet, value, source: "scorer", confidence: Math.min(1, answer.p) };
}

function unionValues(
  rules: FacetTag[],
  scorer: FacetTag | null,
  cap: number
): FacetTag[] {
  const out = [...rules];
  if (scorer && !out.some((t) => t.value === scorer.value)) out.push(scorer);
  return out.slice(0, cap);
}

/**
 * Every typed tag of one story, from its headline, source, category, stored
 * labels and the scorer's answers. Pure; ingest, rescore and the backfill
 * call it, so the same story always gets the same rows.
 */
export function deriveFacets(input: FacetInput): FacetTag[] {
  const entities = entityTags(input.title, input.labels);
  const kindRule = ruleKind(input);
  const kind = kindRule
    ? rule("kind", kindRule)
    : scorerTag("kind", input.scorer?.kind);

  const entityIds = new Set(entities.map((t) => t.value));
  const modalityRules = MODALITY_RULES.filter(
    ([value, words]) =>
      words.test(input.title) ||
      (value === "video" && (entityIds.has("sora") || entityIds.has("veo"))) ||
      (value === "image" && entityIds.has("flux"))
  ).map(([value]) => rule("modality", value));
  const modalities = unionValues(
    modalityRules,
    scorerTag("modality", input.scorer?.modality),
    MAX_MODALITIES
  );

  const audienceRules = [
    input.category ? CATEGORY_AUDIENCE[input.category] : undefined,
    kind ? KIND_AUDIENCE[kind.value as Kind] : undefined,
  ]
    .filter(
      (v, i, all): v is Audience => v !== undefined && all.indexOf(v) === i
    )
    .map((value) => rule("audience", value));
  const audiences = unionValues(
    audienceRules,
    scorerTag("audience", input.scorer?.audience),
    MAX_AUDIENCES
  );

  const regions = REGION_RULES.filter(([, words]) => words.test(input.title))
    .slice(0, MAX_REGIONS)
    .map(([value]) => rule("region", value));

  const item = {
    title: input.title,
    category: input.category ?? "",
    tags: [...input.labels],
    url: input.url,
    source_id: input.sourceId,
  };
  const topics = INTEREST_IDS.filter((id: InterestId) =>
    matchesInterest(item, id)
  ).map((value) => rule("topic", value));

  return [
    ...entities,
    ...(kind ? [kind] : []),
    ...modalities,
    ...topics,
    ...audiences,
    ...regions,
  ];
}
