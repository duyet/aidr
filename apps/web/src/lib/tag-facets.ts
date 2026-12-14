/**
 * The closed tag vocabulary (plans/content-tags-2026-12.md). Every story's
 * typed tags are rows of (facet, value) with value drawn from this table;
 * ranking, trends, the reader filters and taste keys all read these values.
 * English and Vietnamese labels are written separately and never fall back to
 * each other.
 */

import { INTEREST_IDS, INTEREST_TITLES, type InterestId } from "./interests";
import type { Lang } from "./types";

export const FACETS = [
  "entity",
  "kind",
  "modality",
  "topic",
  "audience",
  "region",
] as const;
export type Facet = (typeof FACETS)[number];

/** Where a row came from, cheapest first. */
export type TagSource = "registry" | "rule" | "scorer";

export interface FacetTag {
  facet: Facet;
  value: string;
  source: TagSource;
  /** 1 for registry and rule rows; the scorer's probability otherwise. */
  confidence: number;
}

type Labels = Record<Lang, string>;

export const KINDS = [
  "release",
  "research",
  "funding",
  "policy",
  "benchmark",
  "open-source",
  "tutorial",
  "opinion",
  "incident",
  "people",
] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_LABELS: Record<Kind, Labels> = {
  release: { en: "Release", vi: "Ra mắt" },
  research: { en: "Research paper", vi: "Nghiên cứu" },
  funding: { en: "Funding & deals", vi: "Gọi vốn, thương vụ" },
  policy: { en: "Policy & regulation", vi: "Chính sách, quản lý" },
  benchmark: { en: "Benchmark & eval", vi: "Benchmark, đánh giá" },
  "open-source": { en: "Open-source drop", vi: "Mở mã nguồn" },
  tutorial: { en: "How-to", vi: "Hướng dẫn" },
  opinion: { en: "Opinion", vi: "Góc nhìn" },
  incident: { en: "Incident & outage", vi: "Sự cố" },
  people: { en: "Hiring & people", vi: "Nhân sự" },
};

export const MODALITIES = [
  "text",
  "image",
  "video",
  "audio",
  "code",
  "agents",
  "robotics",
] as const;
export type Modality = (typeof MODALITIES)[number];

export const MODALITY_LABELS: Record<Modality, Labels> = {
  text: { en: "Text", vi: "Văn bản" },
  image: { en: "Image", vi: "Hình ảnh" },
  video: { en: "Video", vi: "Video" },
  audio: { en: "Audio & voice", vi: "Âm thanh, giọng nói" },
  code: { en: "Code", vi: "Lập trình" },
  agents: { en: "Agents", vi: "Agent" },
  robotics: { en: "Robotics", vi: "Robot" },
};

export const AUDIENCES = ["builder", "researcher", "business"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const AUDIENCE_LABELS: Record<Audience, Labels> = {
  builder: { en: "Builders", vi: "Người xây sản phẩm" },
  researcher: { en: "Researchers", vi: "Nhà nghiên cứu" },
  business: { en: "Business", vi: "Kinh doanh" },
};

export const REGIONS = [
  "us",
  "china",
  "eu",
  "uk",
  "japan",
  "korea",
  "india",
  "taiwan",
  "vietnam",
  "middle-east",
  "russia",
  "canada",
] as const;
export type Region = (typeof REGIONS)[number];

export const REGION_LABELS: Record<Region, Labels> = {
  us: { en: "United States", vi: "Mỹ" },
  china: { en: "China", vi: "Trung Quốc" },
  eu: { en: "Europe", vi: "Châu Âu" },
  uk: { en: "United Kingdom", vi: "Anh" },
  japan: { en: "Japan", vi: "Nhật Bản" },
  korea: { en: "South Korea", vi: "Hàn Quốc" },
  india: { en: "India", vi: "Ấn Độ" },
  taiwan: { en: "Taiwan", vi: "Đài Loan" },
  vietnam: { en: "Vietnam", vi: "Việt Nam" },
  "middle-east": { en: "Middle East", vi: "Trung Đông" },
  russia: { en: "Russia", vi: "Nga" },
  canada: { en: "Canada", vi: "Canada" },
};

export type EntityType = "lab" | "company" | "model" | "product" | "person";

export interface EntityDef {
  type: EntityType;
  /** The display name, the same in both languages. */
  name: string;
  /** For a model or product: the entity that makes it. */
  owner?: string;
}

/**
 * Entity ids are the slugs `items.tags` already uses, so a taste key such as
 * `g:nvidia` keeps meaning the same company.
 */
export const ENTITIES = {
  openai: { type: "lab", name: "OpenAI" },
  anthropic: { type: "lab", name: "Anthropic" },
  google: { type: "lab", name: "Google" },
  meta: { type: "lab", name: "Meta" },
  mistral: { type: "lab", name: "Mistral AI" },
  xai: { type: "lab", name: "xAI" },
  deepseek: { type: "lab", name: "DeepSeek" },
  microsoft: { type: "lab", name: "Microsoft" },
  nvidia: { type: "lab", name: "NVIDIA" },
  cohere: { type: "lab", name: "Cohere" },
  moonshotai: { type: "lab", name: "Moonshot AI" },
  zhipu: { type: "lab", name: "Z.ai" },
  minimax: { type: "lab", name: "MiniMax" },
  bytedance: { type: "lab", name: "ByteDance" },
  tencent: { type: "lab", name: "Tencent" },
  alibaba: { type: "lab", name: "Alibaba" },
  apple: { type: "lab", name: "Apple" },
  "thinking-machines": { type: "lab", name: "Thinking Machines" },
  amazon: { type: "lab", name: "Amazon" },
  ai21: { type: "lab", name: "AI21 Labs" },
  reka: { type: "lab", name: "Reka" },
  ibm: { type: "lab", name: "IBM" },
  stability: { type: "lab", name: "Stability AI" },
  "black-forest-labs": { type: "lab", name: "Black Forest Labs" },
  huggingface: { type: "lab", name: "Hugging Face" },
  perplexity: { type: "lab", name: "Perplexity" },
  "safe-superintelligence": { type: "lab", name: "Safe Superintelligence" },
  baidu: { type: "lab", name: "Baidu" },
  xiaomi: { type: "lab", name: "Xiaomi" },
  stepfun: { type: "lab", name: "StepFun" },
  "sakana-ai": { type: "lab", name: "Sakana AI" },
  elevenlabs: { type: "lab", name: "ElevenLabs" },
  runway: { type: "lab", name: "Runway" },
  amd: { type: "company", name: "AMD" },
  intel: { type: "company", name: "Intel" },
  tsmc: { type: "company", name: "TSMC" },
  broadcom: { type: "company", name: "Broadcom" },
  qualcomm: { type: "company", name: "Qualcomm" },
  micron: { type: "company", name: "Micron" },
  "sk-hynix": { type: "company", name: "SK hynix" },
  samsung: { type: "company", name: "Samsung" },
  asml: { type: "company", name: "ASML" },
  arm: { type: "company", name: "Arm" },
  cerebras: { type: "company", name: "Cerebras" },
  groq: { type: "company", name: "Groq" },
  coreweave: { type: "company", name: "CoreWeave" },
  nebius: { type: "company", name: "Nebius" },
  oracle: { type: "company", name: "Oracle" },
  softbank: { type: "company", name: "SoftBank" },
  salesforce: { type: "company", name: "Salesforce" },
  databricks: { type: "company", name: "Databricks" },
  snowflake: { type: "company", name: "Snowflake" },
  palantir: { type: "company", name: "Palantir" },
  cloudflare: { type: "company", name: "Cloudflare" },
  github: { type: "company", name: "GitHub" },
  tesla: { type: "company", name: "Tesla" },
  spacex: { type: "company", name: "SpaceX" },
  waymo: { type: "company", name: "Waymo" },
  huawei: { type: "company", name: "Huawei" },
  scale: { type: "company", name: "Scale AI" },
  gpt: { type: "model", name: "GPT", owner: "openai" },
  sora: { type: "model", name: "Sora", owner: "openai" },
  claude: { type: "model", name: "Claude", owner: "anthropic" },
  gemini: { type: "model", name: "Gemini", owner: "google" },
  gemma: { type: "model", name: "Gemma", owner: "google" },
  veo: { type: "model", name: "Veo", owner: "google" },
  llama: { type: "model", name: "Llama", owner: "meta" },
  grok: { type: "model", name: "Grok", owner: "xai" },
  qwen: { type: "model", name: "Qwen", owner: "alibaba" },
  kimi: { type: "model", name: "Kimi", owner: "moonshotai" },
  glm: { type: "model", name: "GLM", owner: "zhipu" },
  nemotron: { type: "model", name: "Nemotron", owner: "nvidia" },
  phi: { type: "model", name: "Phi", owner: "microsoft" },
  granite: { type: "model", name: "Granite", owner: "ibm" },
  flux: { type: "model", name: "FLUX", owner: "black-forest-labs" },
  ernie: { type: "model", name: "ERNIE", owner: "baidu" },
  chatgpt: { type: "product", name: "ChatGPT", owner: "openai" },
  codex: { type: "product", name: "Codex", owner: "openai" },
  "claude-code": { type: "product", name: "Claude Code", owner: "anthropic" },
  copilot: { type: "product", name: "Copilot", owner: "microsoft" },
  cursor: { type: "product", name: "Cursor" },
  windsurf: { type: "product", name: "Windsurf" },
  vllm: { type: "product", name: "vLLM" },
  ollama: { type: "product", name: "Ollama" },
  langchain: { type: "product", name: "LangChain" },
  mcp: { type: "product", name: "MCP", owner: "anthropic" },
  "sam-altman": { type: "person", name: "Sam Altman" },
  "dario-amodei": { type: "person", name: "Dario Amodei" },
  "demis-hassabis": { type: "person", name: "Demis Hassabis" },
  "elon-musk": { type: "person", name: "Elon Musk" },
  "jensen-huang": { type: "person", name: "Jensen Huang" },
  "mark-zuckerberg": { type: "person", name: "Mark Zuckerberg" },
  "satya-nadella": { type: "person", name: "Satya Nadella" },
  "sundar-pichai": { type: "person", name: "Sundar Pichai" },
  "ilya-sutskever": { type: "person", name: "Ilya Sutskever" },
  "yann-lecun": { type: "person", name: "Yann LeCun" },
  "donald-trump": { type: "person", name: "Donald Trump" },
} as const satisfies Record<string, EntityDef>;
export type EntityId = keyof typeof ENTITIES;

export const ENTITY_IDS = Object.keys(ENTITIES) as EntityId[];

/**
 * Other spellings of a closed value, keyed by `facetKey`. Legacy
 * `items.tags` slugs and `topics` canonicals that mean an entity also map
 * here, so a stored scorer tag resolves to the same id.
 */
export const ALIASES: Readonly<
  Partial<Record<Facet, Readonly<Record<string, string>>>>
> = {
  entity: {
    "open-ai": "openai",
    "google-deepmind": "google",
    deepmind: "google",
    alphabet: "google",
    "meta-ai": "meta",
    facebook: "meta",
    "mistral-ai": "mistral",
    "x-ai": "xai",
    "deepseek-ai": "deepseek",
    "moonshot-ai": "moonshotai",
    moonshot: "moonshotai",
    zai: "zhipu",
    "z-ai": "zhipu",
    "zhipu-ai": "zhipu",
    "byte-dance": "bytedance",
    aws: "amazon",
    "amazon-web-services": "amazon",
    "thinking-machines-lab": "thinking-machines",
    "stability-ai": "stability",
    bfl: "black-forest-labs",
    "hugging-face": "huggingface",
    ssi: "safe-superintelligence",
    "eleven-labs": "elevenlabs",
    "sk-hynix-inc": "sk-hynix",
    hynix: "sk-hynix",
    "scale-ai": "scale",
    "github-copilot": "copilot",
    "microsoft-copilot": "copilot",
    "model-context-protocol": "mcp",
    zuckerberg: "mark-zuckerberg",
    trump: "donald-trump",
    altman: "sam-altman",
    musk: "elon-musk",
  },
  kind: {
    launch: "release",
    "model-release": "release",
    paper: "research",
    "research-paper": "research",
    deal: "funding",
    acquisition: "funding",
    regulation: "policy",
    law: "policy",
    eval: "benchmark",
    evaluation: "benchmark",
    oss: "open-source",
    "how-to": "tutorial",
    guide: "tutorial",
    outage: "incident",
    hiring: "people",
  },
  modality: {
    language: "text",
    llm: "text",
    vision: "image",
    speech: "audio",
    voice: "audio",
    music: "audio",
    coding: "code",
    agent: "agents",
    agentic: "agents",
    robot: "robotics",
  },
  audience: {
    builders: "builder",
    developer: "builder",
    developers: "builder",
    engineer: "builder",
    researchers: "researcher",
    executive: "business",
    investors: "business",
  },
  region: {
    usa: "us",
    "united-states": "us",
    america: "us",
    europe: "eu",
    "european-union": "eu",
    britain: "uk",
    "united-kingdom": "uk",
    "south-korea": "korea",
    "viet-nam": "vietnam",
  },
};

const VALUES: Readonly<Record<Facet, ReadonlySet<string>>> = {
  entity: new Set(ENTITY_IDS),
  kind: new Set(KINDS),
  modality: new Set(MODALITIES),
  topic: new Set(INTEREST_IDS),
  audience: new Set(AUDIENCES),
  region: new Set(REGIONS),
};

/** The slug a raw label folds to before the alias lookup. */
export function facetKey(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_./]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The closed value `raw` names in `facet`, or null. */
export function normalizeFacetValue(facet: Facet, raw: string): string | null {
  if (facet === "topic") {
    return VALUES.topic.has(raw) ? raw : null;
  }
  const key = facetKey(raw);
  if (!key) return null;
  if (VALUES[facet].has(key)) return key;
  const alias = ALIASES[facet]?.[key];
  if (alias) return alias;
  if (key.endsWith("s")) {
    const singular = key.slice(0, -1);
    if (VALUES[facet].has(singular)) return singular;
    return ALIASES[facet]?.[singular] ?? null;
  }
  return null;
}

export function isFacet(raw: unknown): raw is Facet {
  return typeof raw === "string" && (FACETS as readonly string[]).includes(raw);
}

/** The reader-facing name of a value, in one language only. */
export function facetLabel(facet: Facet, value: string, lang: Lang): string {
  switch (facet) {
    case "entity":
      return ENTITIES[value as EntityId]?.name ?? value;
    case "kind":
      return KIND_LABELS[value as Kind]?.[lang] ?? value;
    case "modality":
      return MODALITY_LABELS[value as Modality]?.[lang] ?? value;
    case "topic":
      return INTEREST_TITLES[value as InterestId]?.[lang] ?? value;
    case "audience":
      return AUDIENCE_LABELS[value as Audience]?.[lang] ?? value;
    case "region":
      return REGION_LABELS[value as Region]?.[lang] ?? value;
  }
}

export const VOCABULARY_SIZES: Readonly<Record<Facet, number>> = {
  entity: VALUES.entity.size,
  kind: VALUES.kind.size,
  modality: VALUES.modality.size,
  topic: VALUES.topic.size,
  audience: VALUES.audience.size,
  region: VALUES.region.size,
};
