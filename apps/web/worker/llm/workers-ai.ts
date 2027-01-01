import type { Env } from "../types.js";
import { MAX_TOKENS } from "./transport.js";
import type { AnyrouterCompletion, ChatMessage } from "./types.js";

/** Model ids that run on the Worker's AI binding, not through AnyRouter. They
 *  are the last hops of a chain, for when AnyRouter cannot answer. */
export function isWorkersAiModel(model: string): boolean {
  return model.startsWith("@cf/");
}

/** The first `max` AnyRouter ids, and every Workers AI id behind them. */
export function capChain(models: string[], max: number): string[] {
  return [
    ...models.filter((model) => !isWorkersAiModel(model)).slice(0, max),
    ...models.filter(isWorkersAiModel),
  ];
}

/** Workers Free gives 10,000 neurons a day, back at 00:00 UTC (code 3036). */
export class WorkersAiCapError extends Error {
  constructor() {
    super("workers ai daily neuron cap reached");
  }
}

/** The model has no room for the request right now (code 3040). */
export class WorkersAiBusyError extends Error {
  constructor() {
    super("workers ai out of capacity");
  }
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
    neurons?: number;
  };
}

interface ChatRunner {
  run(
    model: string,
    input: Record<string, unknown>,
    options: { signal: AbortSignal }
  ): Promise<ChatCompletion>;
}

/** The binding throws `AiError` with the internal code first: "3036: You have…". */
function toWorkersAiError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  const code = /\b([3-9]\d{3}):/.exec(message)?.[1];
  if (code === "3036" || /daily free allocation/i.test(message))
    return new WorkersAiCapError();
  if (code === "3040") return new WorkersAiBusyError();
  return new Error(`workers ai request failed: ${code ?? "no code"}`);
}

export async function runWorkersAi(
  env: Env,
  model: string,
  messages: ChatMessage[],
  opts: { signal: AbortSignal; maxTokens?: number; maxOutputChars?: number }
): Promise<AnyrouterCompletion> {
  if (!env.AI) throw new Error("workers ai is not configured");
  const ai = env.AI as unknown as ChatRunner;
  let out: ChatCompletion;
  try {
    out = await ai.run(
      model,
      {
        messages,
        temperature: 0,
        max_completion_tokens: opts.maxTokens ?? MAX_TOKENS,
        // Both models reason by default, and GLM then runs out of output
        // tokens before its JSON ends (2027-01-01).
        chat_template_kwargs: { enable_thinking: false },
      },
      { signal: opts.signal }
    );
  } catch (error) {
    throw toWorkersAiError(error);
  }
  const content = out.choices?.[0]?.message?.content ?? "";
  if (!content.trim()) throw new Error("workers ai response missing content");
  if (opts.maxOutputChars && content.length > opts.maxOutputChars)
    throw new Error("workers ai response exceeded output bound");
  const usage = out.usage;
  console.log(
    `workers ai ${model} used ${usage?.neurons ?? "unknown"} neurons`
  );
  const promptTokens = usage?.prompt_tokens ?? null;
  const completionTokens = usage?.completion_tokens ?? null;
  return {
    content,
    tokens:
      usage?.total_tokens ?? (promptTokens ?? 0) + (completionTokens ?? 0),
    promptTokens,
    completionTokens,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens ?? null,
    costUsd: null,
  };
}
