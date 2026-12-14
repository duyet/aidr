/**
 * The logo of every entity tag, in one place. A lab with a curated mark uses
 * it (the PNGs the Models page serves from `/media/providers`); a model or
 * product uses its owner's; anything else uses the favicon of its official
 * domain. People have no logo.
 *
 * The map is shipped whole, keyed by entity id and by every alias, because
 * story payloads carry plain tag strings: one small cacheable document
 * (`/api/tag-logos`) beats a logo on every tag of every story. Web imports
 * the same map, so both clients stay in step.
 */
import { labLogoPath, labOf } from "../../worker/model-releases/logos.js";
import {
  ALIASES,
  ENTITIES,
  type EntityId,
  normalizeFacetValue,
} from "./tag-facets";
import { SITE_URL } from "./site";

/** Official domain of an entity with no curated lab mark. */
const DOMAINS: Partial<Record<EntityId, string>> = {
  huggingface: "huggingface.co",
  perplexity: "perplexity.ai",
  "safe-superintelligence": "ssi.inc",
  baidu: "baidu.com",
  xiaomi: "mi.com",
  stepfun: "stepfun.com",
  "sakana-ai": "sakana.ai",
  elevenlabs: "elevenlabs.io",
  runway: "runwayml.com",
  amd: "amd.com",
  intel: "intel.com",
  tsmc: "tsmc.com",
  broadcom: "broadcom.com",
  qualcomm: "qualcomm.com",
  micron: "micron.com",
  "sk-hynix": "skhynix.com",
  samsung: "samsung.com",
  asml: "asml.com",
  arm: "arm.com",
  cerebras: "cerebras.ai",
  groq: "groq.com",
  coreweave: "coreweave.com",
  nebius: "nebius.com",
  oracle: "oracle.com",
  softbank: "softbank.jp",
  salesforce: "salesforce.com",
  databricks: "databricks.com",
  snowflake: "snowflake.com",
  palantir: "palantir.com",
  cloudflare: "cloudflare.com",
  github: "github.com",
  tesla: "tesla.com",
  spacex: "spacex.com",
  waymo: "waymo.com",
  huawei: "huawei.com",
  scale: "scale.com",
  cursor: "cursor.com",
  windsurf: "windsurf.com",
  vllm: "vllm.ai",
  ollama: "ollama.com",
  langchain: "langchain.com",
};

function faviconUrl(host: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
}

function entityLogo(id: EntityId): string | null {
  const def = ENTITIES[id] as { type: string; owner?: string };
  if (def.type === "person") return null;
  const lab = labOf(id) ?? (def.owner ? labOf(def.owner) : null);
  if (lab) return `${SITE_URL}${labLogoPath(lab)}`;
  const host =
    DOMAINS[id] ?? (def.owner ? DOMAINS[def.owner as EntityId] : undefined);
  return host ? faviconUrl(host) : null;
}

function buildMap(): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const id of Object.keys(ENTITIES) as EntityId[]) {
    const url = entityLogo(id);
    if (url) out[id] = url;
  }
  for (const [alias, id] of Object.entries(ALIASES.entity ?? {})) {
    if (out[id]) out[alias] = out[id];
  }
  return out;
}

/** Entity id or alias (lowercase slug) to logo URL. */
export const TAG_LOGOS: Readonly<Record<string, string>> = buildMap();

/** The logo for a story tag, or null for a tag that is not a known entity. */
export function tagLogo(tag: string): string | null {
  const id = normalizeFacetValue("entity", tag);
  return id ? (TAG_LOGOS[id] ?? null) : null;
}
