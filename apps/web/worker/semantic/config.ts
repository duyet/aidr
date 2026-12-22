import type { Env } from "../types.js";

export type SemanticMode = "off" | "shadow" | "on";

export const EMBEDDING_MODEL = "@cf/google/embeddinggemma-2";
export const EMBEDDING_DIMENSIONS = 768;

/** Workers AI pricing page, 2026-12-22: 154 neurons per million input tokens. */
export const NEURONS_PER_MILLION_TOKENS = 154;
export const FREE_NEURONS_PER_DAY = 10_000;

/** Longest text sent for one embedding, prefix included. The tokenizer falls
 * back to one token per UTF-8 byte, so a text never costs more tokens. */
export const EMBEDDING_TEXT_MAX_BYTES = 1_000;

/** Vectorize includes 10M stored dimensions: 13,020 vectors of 768. */
const MAX_VECTORS = 13_000;

const HARD_MAX_TEXTS = 20_000;

/** Billed queried dimensions are (queries + stored vectors) x 768 a month and
 * 50M are included. With 13,000 stored that leaves 52,104 queries a month. */
const HARD_MAX_QUERIES = 1_600;

export interface SemanticConfig {
  index: boolean;
  dedupe: SemanticMode;
  related: SemanticMode;
  search: boolean;
  dailyTexts: number;
  dailyQueries: number;
  dailySearches: number;
  retentionDays: number;
  maxVectors: number;
  duplicateMin: number;
  differentMax: number;
  relatedMin: number;
  searchMin: number;
}

function mode(value: string | undefined): SemanticMode {
  return value === "on" || value === "shadow" ? value : "off";
}

/** A daily cap from a var: `fallback` when it is not a whole number, never
 * more than `max`. */
export function limit(
  value: string | undefined,
  fallback: number,
  max: number
) {
  const n = Number(value);
  if (!value?.trim() || !Number.isInteger(n) || n < 0) return fallback;
  return Math.min(n, max);
}

function score(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value?.trim() && n > 0 && n <= 1 ? n : fallback;
}

export function semanticConfig(env: Env): SemanticConfig {
  const duplicateMin = score(env.SEMANTIC_DUPLICATE_MIN, 0.92);
  return {
    index: env.SEMANTIC_INDEX === "on",
    dedupe: mode(env.SEMANTIC_DEDUPE),
    related: mode(env.SEMANTIC_RELATED),
    search: env.SEMANTIC_SEARCH === "on",
    dailyTexts: limit(env.SEMANTIC_DAILY_TEXTS, 3_000, HARD_MAX_TEXTS),
    dailyQueries: limit(env.SEMANTIC_DAILY_QUERIES, 1_500, HARD_MAX_QUERIES),
    dailySearches: limit(env.SEMANTIC_DAILY_SEARCHES, 500, HARD_MAX_QUERIES),
    retentionDays: Math.max(1, limit(env.SEMANTIC_RETENTION_DAYS, 60, 365)),
    maxVectors: MAX_VECTORS,
    duplicateMin,
    differentMax: Math.min(
      score(env.SEMANTIC_DIFFERENT_MAX, 0.6),
      duplicateMin
    ),
    relatedMin: score(env.SEMANTIC_RELATED_MIN, 0.7),
    searchMin: score(env.SEMANTIC_SEARCH_MIN, 0.5),
  };
}
