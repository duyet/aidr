/**
 * The logo a model release shows next to its organization (ALGORITHM.md,
 * "Model releases"), in this order:
 *
 * 1. A curated mark of a major lab, a PNG in `public/media/providers` that we
 *    serve ourselves (rebuilt by `scripts/render-model-logos.sh`). The
 *    organization is matched by alias: `orgKey` lowercases and drops
 *    everything but letters and digits, so `Z.AI`, `z-ai` and `zai` are one
 *    key, and `meta-llama`, `facebook` and `Meta` one lab.
 * 2. The Hugging Face avatar of the organization, resolved at ingest and
 *    stored in `hf_org_avatars` (org-avatars.ts).
 * 3. Nothing. The app draws its monogram.
 */
import { SITE_URL } from "../../src/lib/site.js";

/** Bump with the file name in `scripts/render-model-logos.sh` when a mark changes. */
export const PROVIDER_LOGO_VERSION = 1;
export const PROVIDER_LOGO_DIR = "/media/providers";

/** Slug (the file name) to every organization name that is that lab. */
const LAB_ALIASES = {
  openai: ["openai"],
  anthropic: ["anthropic"],
  google: [
    "google",
    "deepmind",
    "googledeepmind",
    "googleai",
    "googlebrain",
    "googleresearch",
  ],
  meta: [
    "meta",
    "metallama",
    "facebook",
    "facebookresearch",
    "facebookairesearch",
    "metaai",
  ],
  mistral: ["mistral", "mistralai"],
  xai: ["xai", "xaiorg"],
  deepseek: ["deepseek", "deepseekai"],
  qwen: ["qwen", "alibaba", "alibabanlp", "alibabaqwen", "alibabagroup"],
  microsoft: ["microsoft"],
  nvidia: ["nvidia"],
  cohere: ["cohere", "coherelabs", "cohereforai"],
  moonshotai: ["moonshot", "moonshotai"],
  zai: ["zai", "zaiorg", "zhipu", "zhipuai", "thudm"],
  minimax: ["minimax", "minimaxai"],
  bytedance: ["bytedance", "bytedanceseed", "bytedanceresearch"],
  tencent: ["tencent", "tencenthunyuan", "hunyuan"],
  apple: ["apple"],
  thinkingmachines: ["thinkingmachines", "thinkingmachineslab"],
  amazon: ["amazon", "aws"],
  ai21: ["ai21", "ai21labs"],
  reka: ["reka", "rekaai", "rekalabs"],
  ibm: ["ibm", "ibmgranite", "ibmresearch"],
  stability: ["stability", "stabilityai"],
  blackforestlabs: ["blackforestlabs", "bfl"],
} as const;

export type LabSlug = keyof typeof LAB_ALIASES;

/** How a curated lab is named in the Models filter sheet. */
export const LAB_NAMES: Readonly<Record<LabSlug, string>> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  meta: "Meta",
  mistral: "Mistral AI",
  xai: "xAI",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  microsoft: "Microsoft",
  nvidia: "NVIDIA",
  cohere: "Cohere",
  moonshotai: "Moonshot AI",
  zai: "Z.ai",
  minimax: "MiniMax",
  bytedance: "ByteDance",
  tencent: "Tencent",
  apple: "Apple",
  thinkingmachines: "Thinking Machines",
  amazon: "Amazon",
  ai21: "AI21 Labs",
  reka: "Reka",
  ibm: "IBM",
  stability: "Stability AI",
  blackforestlabs: "Black Forest Labs",
};

export const LAB_SLUGS = Object.keys(LAB_ALIASES) as LabSlug[];

const SLUG_BY_ORG_KEY = new Map<string, LabSlug>(
  LAB_SLUGS.flatMap((slug) =>
    LAB_ALIASES[slug].map((alias) => [alias, slug] as const)
  )
);

/** `Z.AI`, `z-ai` and `zai` are all `zai`. */
export function orgKey(org: string): string {
  return org.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** The lab an organization name belongs to, or null. */
export function labOf(org: string): LabSlug | null {
  return SLUG_BY_ORG_KEY.get(orgKey(org)) ?? null;
}

export function labLogoPath(slug: LabSlug): string {
  return `${PROVIDER_LOGO_DIR}/${slug}-v${PROVIDER_LOGO_VERSION}.png`;
}

/** The curated mark of a major lab, an absolute URL on our own host. */
export function curatedLogo(org: string): string | null {
  const slug = labOf(org);
  return slug ? `${SITE_URL}${labLogoPath(slug)}` : null;
}

/** Where a stored avatar may come from. Anything else is dropped. */
const AVATAR_HOST = "https://cdn-avatars.huggingface.co/";

/** The logo for `org`: its curated mark, else its stored Hugging Face avatar, else null. */
export function modelOrgLogo(
  org: string,
  avatarUrl: string | null | undefined
): string | null {
  return (
    curatedLogo(org) ?? (avatarUrl?.startsWith(AVATAR_HOST) ? avatarUrl : null)
  );
}
