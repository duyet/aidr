import { callAnyrouter } from "./llm/call.js";
import { parseJson } from "./llm/json.js";
import {
  loadKnownTopics,
  scoredOrFallbackTags,
  type TaggableStory,
} from "./tag-fallback.js";
import type { Env } from "./types.js";

export const MAX_TAGS_PER_ITEM = 6;
export const MAX_MERGED_TOPICS = 8;
export const MAX_EXISTING_CANONICALS_IN_PROMPT = 150;
export const MAX_UNSEEN_TOPICS_IN_PROMPT = 100;

const DASH_VARIANTS = /[\u2010-\u2015\u2212]/g;

export function foldTopicText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(DASH_VARIANTS, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTopicName(raw: string): string {
  return foldTopicText(raw)
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function dedupeNormalized(tags: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    const normalized = normalizeTopicName(tag);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

export function unionTopics(
  base: string[],
  incoming: string[],
  cap: number
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const topic of [...base, ...incoming]) {
    if (out.length >= cap) break;
    if (seen.has(topic)) continue;
    seen.add(topic);
    out.push(topic);
  }
  return out;
}

export function buildTopicMappingPrompt(
  unseen: string[],
  existingCanonicals: string[]
): string {
  return `You are maintaining a canonical topic taxonomy for an AI/tech news site. Topic names are lowercase-kebab-case, a mix of entities (anthropic, openai, nvidia) and themes (open-source, multi-agent, fine-tuning).

Existing canonical topics (reuse one of these whenever the concept is the same — never create a near-duplicate like "opensource" when "open-source" already exists, or "llms" when "llm" already exists; always prefer the singular, standard form):
${JSON.stringify(existingCanonicals)}

For each of the following NEW topic name candidates, decide: does it mean the same concept as one of the existing canonical topics above? If so, map it to that exact existing canonical string. If it's a genuinely new concept not covered above, map it to itself (its own normalized form becomes a new canonical).

New candidates:
${JSON.stringify(unseen)}

Respond with strict JSON only: {"mappings":[{"name":"llms","canonical":"llm"}]}`;
}

export function parseTopicMappingResponse(
  raw: string,
  unseen: string[],
  existingCanonicals: readonly string[]
): Map<string, string> {
  const allowed = new Set(existingCanonicals);
  const result = new Map<string, string>();
  for (const name of unseen) result.set(name, name);

  try {
    const parsed = parseJson<{ mappings?: unknown }>(raw);
    if (!Array.isArray(parsed.mappings)) return result;
    for (const entry of parsed.mappings) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      if (typeof e.name !== "string" || typeof e.canonical !== "string") {
        continue;
      }
      const name = normalizeTopicName(e.name);
      const canonical = normalizeTopicName(e.canonical);
      if (!name || !canonical || !result.has(name)) continue;
      if (canonical !== name && !allowed.has(canonical)) continue;
      result.set(name, canonical);
    }
  } catch {}
  return result;
}

async function mapUnseenTopics(
  env: Env,
  unseen: string[],
  existingCanonicals: string[]
): Promise<Map<string, string>> {
  if (unseen.length === 0) return new Map();

  const identity = new Map(unseen.map((name) => [name, name]));
  const asked = unseen.slice(0, MAX_UNSEEN_TOPICS_IN_PROMPT);
  const prompt = buildTopicMappingPrompt(
    asked,
    existingCanonicals.slice(0, MAX_EXISTING_CANONICALS_IN_PROMPT)
  );

  try {
    const { content } = await callAnyrouter(
      env,
      [{ role: "user", content: prompt }],
      { json: true, modelSpec: env.ANYROUTER_MODEL }
    );
    return new Map([
      ...identity,
      ...parseTopicMappingResponse(content, asked, existingCanonicals),
    ]);
  } catch (error) {
    console.error("mapUnseenTopics failed:", error);
    return identity;
  }
}

export interface ScoredStoryTags extends TaggableStory {
  tags: readonly string[];
}

export async function normalizeTopics(
  env: Env,
  storiesById: ReadonlyMap<string, ScoredStoryTags>,
  now: number
): Promise<Map<string, string[]>> {
  const canonicalTagsByItem = new Map<string, string[]>();
  if (storiesById.size === 0) return canonicalTagsByItem;

  const existingByName = await loadKnownTopics(env.DB);
  const existingCanonicals = [...new Set(existingByName.values())];

  const normalizedTagsByItem = new Map<string, string[]>();
  const allNormalized = new Set<string>();
  for (const [itemId, story] of storiesById) {
    const normalized = scoredOrFallbackTags(story, existingByName);
    normalizedTagsByItem.set(itemId, normalized);
    for (const name of normalized) allNormalized.add(name);
  }

  const unseen = [...allNormalized].filter((name) => !existingByName.has(name));
  const mapping = await mapUnseenTopics(env, unseen, existingCanonicals);

  const resolvedByName = new Map<string, string>();
  for (const name of allNormalized) {
    resolvedByName.set(
      name,
      existingByName.get(name) ?? mapping.get(name) ?? name
    );
  }

  const occurrences = new Map<string, number>();
  for (const normalized of normalizedTagsByItem.values()) {
    for (const name of normalized) {
      occurrences.set(name, (occurrences.get(name) ?? 0) + 1);
    }
  }

  const statements: D1PreparedStatement[] = [];
  for (const [name, canonical] of resolvedByName) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO topics (name, canonical, count, last_seen)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           canonical = excluded.canonical,
           count = count + excluded.count,
           last_seen = excluded.last_seen`
      ).bind(name, canonical, occurrences.get(name) ?? 0, now)
    );
  }
  if (statements.length > 0) await env.DB.batch(statements);

  for (const [itemId, normalized] of normalizedTagsByItem) {
    const canonicals = unionTopics(
      normalized.map((name) => resolvedByName.get(name) ?? name),
      [],
      MAX_TAGS_PER_ITEM
    );
    canonicalTagsByItem.set(itemId, canonicals);
  }
  return canonicalTagsByItem;
}
