import { dedupeNormalized, normalizeTopicName } from "./topics.js";
import type { Env } from "./types.js";

export type KnownTopics = ReadonlyMap<string, string>;

export interface TaggableStory {
  title: string;
  sourceId: string;
}

const FALLBACK_MAX_TAGS = 3;

const FALLBACK_ENTITIES: ReadonlySet<string> = new Set(
  `openai anthropic google meta xai microsoft amazon nvidia deepseek
  huggingface alibaba perplexity mistral apple tesla softbank amd oracle
  stripe openrouter waymo xiaomi spacex deepmind google-deepmind huawei
  palantir coreweave intel salesforce tsmc broadcom github samsung tencent
  bytedance nebius shopify cloudflare sk-hynix mediatek ibm qualcomm micron
  paypal minimax zhipu stepfun sakana-ai cerebras asml mozilla airbnb
  accenture uber tiktok lumentum heygen
  claude gpt grok gemini qwen codex glm copilot llama gemma kimi cursor vllm
  ollama langchain bedrock sagemaker tpu ios android
  sam-altman elon-musk jensen-huang zuckerberg trump
  china taiwan japan south-korea russia vietnam iran europe uk ukraine`
    .trim()
    .split(/\s+/)
);

const ENTITY_ALIASES: Readonly<Record<string, string>> = {
  alphabet: "google",
  aws: "amazon",
  chatgpt: "gpt",
  "hugging-face": "huggingface",
  iphone: "apple",
  starship: "spacex",
};

const THEME_KEYWORDS: readonly (readonly [topic: string, words: RegExp])[] = [
  ["agent", /\bAI agents?\b|\bagentic\b/i],
  ["llm", /\bLLMs?\b|\blarge language models?\b/i],
  ["open-source", /\bopen[- ]source\b|mã nguồn mở/i],
  ["chips", /\b(chips?|chipmak\w*|semiconductors?|HBM|GPUs?)\b|bán dẫn/i],
  ["data-center", /\bdata[- ]cent(er|re)s?\b|trung tâm dữ liệu/i],
  ["robotics", /\b(robots?|robotics?|humanoids?)\b/i],
  [
    "funding",
    /\b[Rr]ais(es?|ed) \$|\b[Ff]unding [Rr]ound\b|\bSeries [A-F]\b|gọi vốn/,
  ],
  ["regulation", /\bregulat(ions?|ors?|ory)\b|\blawmakers\b|\bAI Act\b/i],
  [
    "layoffs",
    /\blay(s|ing)? off\b|\bjob cuts\b|\bcuts? [\d,.]+%? (of )?(its )?(\w+ )?(staff|jobs|workers|employees)\b|sa thải/i,
  ],
  ["healthcare", /\bhealth ?care\b|\bhospitals?\b|\bpatients?\b|(^|\s)y tế/i],
  ["education", /\beducation\b|giáo dục/i],
  ["smartphone", /\bsmartphones?\b|điện thoại/i],
  ["innovation", /đổi mới sáng tạo/i],
  ["vietnam", /\bViệt Nam\b|\bVietnam(ese)?\b/],
  ["economy", /\binflation\b|\bGDP\b|\btrade deficit\b|\beconom(y|ic)\b/i],
];

const SOURCE_THEMES: Readonly<Record<string, string>> = {
  "arxiv-research": "research",
  "hf-papers": "research",
};

export const FALLBACK_THEMES: readonly string[] = [
  ...THEME_KEYWORDS.map(([topic]) => topic),
  ...Object.values(SOURCE_THEMES),
];

const LONGEST_NAME_WORDS = 3;

const NAME_WORD = /^(?=.*[A-Z])[A-Za-z0-9][A-Za-z0-9.+&-]*$/;

function headlineWords(title: string): string[] {
  return title
    .split(/[\s,:;!?()[\]"“”|/—–]+/)
    .map((word) => word.replace(/['’]s$/, "").replace(/^['‘]|['’.]$/g, ""))
    .filter(Boolean);
}

function headlineEntities(title: string, known: KnownTopics): string[] {
  const words = headlineWords(title);
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    let matched = 0;
    for (let n = Math.min(LONGEST_NAME_WORDS, words.length - i); n > 0; n--) {
      const gram = words.slice(i, i + n);
      if (!gram.every((word) => NAME_WORD.test(word))) continue;
      const name = normalizeTopicName(gram.join(" "));
      const canonical =
        ENTITY_ALIASES[name] ?? (known.get(name) === name ? name : undefined);
      if (!canonical || !FALLBACK_ENTITIES.has(canonical)) continue;
      out.push(canonical);
      matched = n;
      break;
    }
    i += matched || 1;
  }
  return out;
}

export function fallbackTags(
  story: TaggableStory,
  known: KnownTopics
): string[] {
  const candidates = [
    ...headlineEntities(story.title, known),
    ...THEME_KEYWORDS.filter(([, words]) => words.test(story.title)).map(
      ([topic]) => topic
    ),
    ...(SOURCE_THEMES[story.sourceId] ? [SOURCE_THEMES[story.sourceId]] : []),
  ];
  const tags: string[] = [];
  for (const topic of candidates) {
    if (tags.length === FALLBACK_MAX_TAGS) break;
    if (known.get(topic) === topic && !tags.includes(topic)) tags.push(topic);
  }
  return tags;
}

export function scoredOrFallbackTags(
  story: TaggableStory & { tags: readonly string[] },
  known: KnownTopics
): string[] {
  const scored = dedupeNormalized(story.tags);
  return scored.length > 0 ? scored : fallbackTags(story, known);
}

export const KNOWN_TOPICS_SQL = "SELECT name, canonical FROM topics";

export function knownTopicsFromRows(
  rows: readonly Record<string, unknown>[]
): KnownTopics {
  return new Map(rows.map((row) => [String(row.name), String(row.canonical)]));
}

export async function loadKnownTopics(db: Env["DB"]): Promise<KnownTopics> {
  const { results } = await db.prepare(KNOWN_TOPICS_SQL).all();
  return knownTopicsFromRows(results ?? []);
}
