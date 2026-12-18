/**
 * Which lab a model belongs to and whether it is that lab's flagship
 * (ALGORITHM.md, "Model releases"). A curated table, read at write time and
 * by the backfill's reclassify pass; nothing here calls a model.
 */
import { stripSettingSuffix } from "./facts.js";
import { labOf, orgKey } from "./logos.js";

interface FlagshipLine {
  /** The lab's top line, matched against the model name. */
  line: RegExp;
  /** Tiers and side products of that line that are not the flagship. */
  minor?: RegExp;
  /** A tier word that makes any size the flagship (`Qwen3-Max`). */
  tier?: RegExp;
  /** The line ships many sizes and only a tier or a large size counts. */
  sizedOnly?: boolean;
}

/** Keyed by `labId`. Built from the names Epoch AI and the listings use. */
export const FLAGSHIP_LINES: Readonly<Record<string, FlagshipLine>> = {
  openai: {
    line: /^(gpt-?\d|o\d\b|chatgpt\b)/i,
    minor:
      /\b(oss|image|images|transcribe|realtime|live|codex|instant|cyber|operator|agent|instruct)\b/i,
  },
  anthropic: { line: /^claude\b/i, minor: /\binstant\b/i },
  google: {
    line: /^(gemini|palm)\b/i,
    minor:
      /\b(flash|robotics|computer use|tts|audio|image|exp|embedding|thinking|gecko|otter|bison)\b|-exp-/i,
  },
  meta: { line: /^(llama|muse)\b/i, minor: /\b(code|image|glimmer)\b/i },
  xai: {
    line: /^grok\b/i,
    minor: /\b(fast|voice|imagine|code|image|build|beta)\b/i,
  },
  deepseek: {
    line: /^deepseek[- ]?(v\d|r\d)/i,
    minor: /\b(flash|prover|math|ocr|coder|zero)\b/i,
  },
  qwen: {
    line: /^(qwen|qwq)/i,
    minor:
      /\b(vl|omni|coder|image|embedding|audio|flash|next|edit|reranker)\b/i,
    tier: /\b(max|plus)\b/i,
    sizedOnly: true,
  },
  mistral: { line: /^(mistral|magistral|pixtral)[- ]?(large|medium)\b/i },
  moonshotai: {
    line: /^kimi[- ]?k\d/i,
    minor: /\b(code|dev|linear)\b/i,
  },
  zai: {
    line: /^glm-?\d/i,
    minor: /\b(flash|air)\b|\dv\b|-\d+b\b/i,
  },
  minimax: { line: /^minimax[- ]?(m\d|text)/i },
  amazon: {
    line: /^(amazon )?nova\b.*\b(pro|premier)\b/i,
    minor: /\b(preview)\b/i,
  },
  cohere: { line: /^(cohere )?command[- ]?(a|r\+|r-plus)\b/i },
  baidu: { line: /^ernie[- ]?\d/i, minor: /\bvl\b/i },
  tencent: { line: /^(tencent )?(hunyuan[- ](large|turbo)|hy\d)/i },
  bytedance: { line: /^doubao[- ]?(seed[- ]?)?[\d.]*[- ]?pro\b/i },
  nvidia: { line: /^nemotron\b.*\bultra\b|^nemotron-4 340b/i },
};

/** Small tiers no lab calls its flagship. */
const MINOR_TIER =
  /\b(mini|nano|lite|tiny|micro|small|haiku|guard|embed|embedding|reranker|tts|ocr|distill)\b|-distill-/i;

/** A total size of 100B or more counts as a flagship size, and 60B or more
 *  when the source marks the model notable (`Llama 3.1-70B`, not
 *  `Llama 2-7B`). */
const FLAGSHIP_MIN_PARAMS = 100e9;
const NOTABLE_MIN_PARAMS = 60e9;

/** The lab an organization is: a curated lab slug (`Google DeepMind` and
 *  `google` are both `google`), else the organization's own key. Epoch
 *  names several organizations or adds a note in brackets: the first one,
 *  without the note, is the lab. */
export function labId(org: string): string {
  const first = org
    .split(",")[0]
    .replace(/\(.*?\)/g, "")
    .trim();
  return labOf(first) ?? orgKey(first);
}

/** `Qwen3-235B-A22B` states 235B, `Qwen3.8-2.4T-A95B` 2.4T; null when the
 *  name states no size. The largest stated size, so MoE totals win. */
export function statedParams(name: string): number | null {
  let best: number | null = null;
  for (const m of name.matchAll(
    /(?<![a-z\d.])(\d+(?:\.\d+)?)([bt])(?![a-z])/gi
  )) {
    const n = Number(m[1]) * (m[2].toLowerCase() === "t" ? 1e12 : 1e9);
    if (best === null || n > best) best = n;
  }
  return best;
}

/** One model's identity across sources: its lab and its name with only
 *  letters and digits, so `Llama 3.1-405B` by `Meta AI` and
 *  `Llama-3.1-405B` by `meta-llama` are one model. A `+` reads as `plus`:
 *  `Command A+` is `command-a-plus`, not `Command A`. */
export function modelIdentity(org: string, name: string): string {
  const base = stripSettingSuffix(name);
  const squashed = base
    .toLowerCase()
    .replace(/\+/g, "plus")
    .replace(/[^a-z0-9]+/g, "");
  return `${labId(org)}/${squashed}`;
}

export interface FlagshipInput {
  org: string;
  name: string;
  /** Another organization's model this one was trained from. */
  baseModel: string | null;
  notable: boolean;
}

/**
 * The lab's top line: an upstream model whose name is in the lab's line,
 * not a small tier or side product, and when the name states a size, a
 * large one. A line that ships many sizes (`sizedOnly`) needs a tier word,
 * a large stated size, or a model the source marks notable.
 */
export function isFlagship(input: FlagshipInput): boolean {
  if (input.baseModel) return false;
  const line = FLAGSHIP_LINES[labId(input.org)];
  const name = input.name.trim();
  if (!line?.line.test(name)) return false;
  if (MINOR_TIER.test(name) || line.minor?.test(name)) return false;
  if (line.tier?.test(name)) return true;
  const size = statedParams(name);
  if (size !== null)
    return (
      size >= FLAGSHIP_MIN_PARAMS ||
      (input.notable && size >= NOTABLE_MIN_PARAMS)
    );
  return !line.sizedOnly || input.notable;
}
