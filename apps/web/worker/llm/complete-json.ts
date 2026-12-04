import type { Env } from "../types.js";
import { callAnyrouter } from "./call.js";
import type { ChatMessage, LlmTask } from "./types.js";

interface CompleteJsonOptions {
  task?: LlmTask;
  timeoutMs?: number;
  maxTokens?: number;
  /** Per-model cap for long prompts (default MODEL_SLICE_MAX_MS). */
  maxSliceMs?: number;
  /** See callAnyrouter `validate`: a false/throwing check logs `bad_output`. */
  validate?: (content: string) => boolean;
}

/** `completeJson` plus the chain id that served the answer, for callers
 *  that judge the output per model (the cluster gate). */
export async function completeJsonWithModel(
  env: Env,
  messages: ChatMessage[],
  opts: CompleteJsonOptions = {}
): Promise<{ content: string; model: string }> {
  const result = await callAnyrouter(env, messages, {
    json: true,
    task: opts.task ?? "other",
    timeoutMs: opts.timeoutMs,
    maxTokens: opts.maxTokens,
    maxSliceMs: opts.maxSliceMs,
    validate: opts.validate,
  });
  return { content: result.content, model: result.model };
}

/** JSON chat completion for callers outside scoring/translate/tldr. */
export async function completeJson(
  env: Env,
  messages: ChatMessage[],
  opts: CompleteJsonOptions = {}
): Promise<string> {
  return (await completeJsonWithModel(env, messages, opts)).content;
}
