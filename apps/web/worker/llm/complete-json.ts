import type { Env } from "../types.js";
import { callAnyrouter } from "./call.js";
import type { ChatMessage, LlmTask } from "./types.js";

interface CompleteJsonOptions {
  task?: LlmTask;
  timeoutMs?: number;
  maxTokens?: number;
  maxSliceMs?: number;
  validate?: (content: string) => boolean;
}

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

export async function completeJson(
  env: Env,
  messages: ChatMessage[],
  opts: CompleteJsonOptions = {}
): Promise<string> {
  return (await completeJsonWithModel(env, messages, opts)).content;
}
