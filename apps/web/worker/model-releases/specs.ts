/**
 * A model's context window and price, read from a catalog or a repo's own
 * config, never inferred (ALGORITHM.md, "Context window and price"). Each
 * source gives `Specs`; `specStatements` writes only what the row lacks, so
 * the first source to state a value keeps it, a rerun writes nothing, and the
 * OpenRouter listing's own upsert (`store.ts`) is never undone.
 */
import { openRouterReleaseFacts, positive, rec } from "./facts.js";

export type ContextSource = "anyrouter" | "openrouter" | "hf-config";
export type PriceSource = "anyrouter" | "openrouter";

export interface Specs {
  contextTokens: number | null;
  /** USD per million tokens. A pair, or both null. */
  priceInPerM: number | null;
  priceOutPerM: number | null;
}

export const NO_SPECS: Specs = {
  contextTokens: null,
  priceInPerM: null,
  priceOutPerM: null,
};

/** The columns of a stored row `specStatements` compares against. */
export interface SpecRow {
  key: string;
  context_tokens: number | null;
  price_in_per_m: number | null;
  price_out_per_m: number | null;
}

export const SPEC_COLUMNS =
  "key, context_tokens, price_in_per_m, price_out_per_m";

/** A price pair counts only when both sides are stated and one is above 0: a
 *  pair of zeros is a free tier or an unset price, not the model's price. */
function pricePair(
  input: number | null,
  output: number | null
): Pick<Specs, "priceInPerM" | "priceOutPerM"> {
  const ok =
    input !== null &&
    output !== null &&
    input >= 0 &&
    output >= 0 &&
    input + output > 0;
  return ok
    ? { priceInPerM: input, priceOutPerM: output }
    : { priceInPerM: null, priceOutPerM: null };
}

/**
 * One entry of AnyRouter's catalog. Its `context_length` is the longest
 * window of any backend it routes to (GPT-4o reads 1,048,576 because one
 * backend states that; OpenAI's own is 128,000), so it counts only when more
 * than half the backends that state a window state that one. The price is
 * `pricing.list_pricing`, the list price AnyRouter states for a model; the
 * plain `pricing` is what AnyRouter charges (credits carry its margin, a
 * free tier is 0), so it is never read as the model's price.
 */
export function anyRouterSpecs(entry: Record<string, unknown>): Specs {
  const list = rec(rec(entry.pricing).list_pricing);
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const top = positive(entry.context_length);
  const windows = (
    Array.isArray(entry.per_upstream) ? entry.per_upstream : []
  ).flatMap((backend) => {
    const window = positive(rec(rec(backend).context).max_length);
    return window === null ? [] : [window];
  });
  const agreeing = windows.filter((window) => window === top).length;
  return {
    contextTokens: top !== null && agreeing * 2 > windows.length ? top : null,
    ...pricePair(num(list.input_per_1m), num(list.output_per_1m)),
  };
}

/** One entry of OpenRouter's catalog: `context_length` and the base
 *  `pricing.prompt` and `completion` per token (a tier above a prompt size
 *  in `overrides` is ignored). `openRouterReleaseFacts` already reads both. */
export function openRouterSpecs(entry: Record<string, unknown>): Specs {
  const facts = openRouterReleaseFacts(entry);
  if (!facts) return NO_SPECS;
  return {
    contextTokens: facts.contextTokens,
    ...pricePair(facts.priceInPerM, facts.priceOutPerM),
  };
}

/**
 * The window a Hugging Face `config.json` states: `max_position_embeddings`,
 * or the length a `rope_scaling` (`rope_parameters`) block states
 * (`original_max_position_embeddings` x `factor`) when that is longer. A
 * Llama 3 config already holds the scaled length, so the product (65536)
 * never lowers it. A multimodal config keeps the text model's window in
 * `text_config` (or `llm_config`).
 */
export function hfConfigContext(config: unknown): number | null {
  const top = rec(config);
  for (const part of [
    top,
    rec(top.text_config),
    rec(top.llm_config),
    rec(top.language_config),
  ]) {
    const rope = rec(part.rope_scaling ?? part.rope_parameters);
    const original = positive(rope.original_max_position_embeddings);
    const factor = positive(rope.factor);
    const scaled = original && factor ? Math.round(original * factor) : 0;
    const stated = Math.max(
      Math.round(positive(part.max_position_embeddings) ?? 0),
      scaled
    );
    if (stated > 0) return stated;
  }
  return null;
}

/**
 * The update statements that take `specs` into a row: the context when the
 * row has none, the price pair when it has neither side. Each WHERE repeats
 * the NULL test, so a value another run wrote first is never replaced.
 */
export function specStatements(
  db: D1Database,
  row: SpecRow,
  specs: Specs,
  sources: { context: ContextSource; price: PriceSource }
): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  if (row.context_tokens === null && specs.contextTokens !== null)
    out.push(
      db
        .prepare(
          "UPDATE model_releases SET context_tokens = ?, context_source = ? WHERE key = ? AND context_tokens IS NULL"
        )
        .bind(Math.round(specs.contextTokens), sources.context, row.key)
    );
  if (
    row.price_in_per_m === null &&
    row.price_out_per_m === null &&
    specs.priceInPerM !== null &&
    specs.priceOutPerM !== null
  )
    out.push(
      db
        .prepare(
          "UPDATE model_releases SET price_in_per_m = ?, price_out_per_m = ?, price_source = ? WHERE key = ? AND price_in_per_m IS NULL AND price_out_per_m IS NULL"
        )
        .bind(specs.priceInPerM, specs.priceOutPerM, sources.price, row.key)
    );
  return out;
}
