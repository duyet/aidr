import { chunk } from "../chunk.js";
import type { Env } from "../types.js";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EMBEDDING_TEXT_MAX_BYTES,
} from "./config.js";

const BATCH = 50;

const encoder = new TextEncoder();

function truncateBytes(text: string, max: number): string {
  const bytes = encoder.encode(text);
  if (bytes.length <= max) return text;
  // `stream` drops a character cut in half instead of emitting U+FFFD.
  return new TextDecoder().decode(bytes.subarray(0, max), { stream: true });
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/** Every story is embedded with the document prefix, whether it is stored,
 * compared or searched, so any two stories are comparable. */
export function storyText(title: string, summary?: string | null): string {
  return truncateBytes(
    `title: ${clean(title)} | text: ${clean(summary ?? "") || clean(title)}`,
    EMBEDDING_TEXT_MAX_BYTES
  );
}

export function queryText(query: string): string {
  return truncateBytes(
    `task: search result | query: ${clean(query)}`,
    EMBEDDING_TEXT_MAX_BYTES
  );
}

export async function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  what: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${what} timed out after ${ms}ms`)),
          ms
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Unit length, so a dot product is the cosine Vectorize reports. */
function normalize(values: unknown): number[] {
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error("embedding has the wrong dimensions");
  }
  const norm = Math.hypot(...(values as number[]));
  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error("embedding is not a usable vector");
  }
  return (values as number[]).map((v) => v / norm);
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

interface EmbeddingRunner {
  run(
    model: string,
    input: { input: string[]; dimensions: number }
  ): Promise<{ data?: { index?: number; embedding?: unknown }[] }>;
}

/** Callers reserve the texts first (`reserveUsage`). Throws on any failure. */
export async function embedTexts(
  env: Env,
  texts: readonly string[],
  timeoutMs: number
): Promise<number[][]> {
  if (!env.AI) throw new Error("AI binding missing");
  const ai = env.AI as unknown as EmbeddingRunner;
  const out: number[][] = [];
  for (const input of chunk(texts, BATCH)) {
    const res = await withTimeout(
      ai.run(EMBEDDING_MODEL, { input, dimensions: EMBEDDING_DIMENSIONS }),
      timeoutMs,
      "embedding"
    );
    const data = res?.data;
    if (!Array.isArray(data) || data.length !== input.length) {
      throw new Error("embedding response does not match its input");
    }
    const vectors = new Array<number[]>(input.length);
    for (const [at, row] of data.entries()) {
      vectors[row.index ?? at] = normalize(row.embedding);
    }
    for (const vector of vectors) {
      if (!vector) throw new Error("embedding response skipped an input");
      out.push(vector);
    }
  }
  return out;
}
