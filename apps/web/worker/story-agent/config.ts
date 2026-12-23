import { limit } from "../semantic/config.js";
import type { Env } from "../types.js";

/** Raise it when the consent screen names new data or a new third party. The
 * app sends the version the reader agreed to; an older one asks again. */
export const AGENT_CONSENT_VERSION = 1;

export const QUESTION_MAX_CHARS = 500;

export interface AgentConfig {
  enabled: boolean;
  models: string;
  readerDaily: number;
  daily: number;
  webDaily: number;
}

/** The second number of each cap is the most a var can set. */
export function agentConfig(env: Env): AgentConfig {
  const models = env.ANYROUTER_AGENT_MODEL?.trim() ?? "";
  return {
    enabled:
      env.AGENT_ENABLED === "true" &&
      Boolean(env.STORY_AGENT && env.ANYROUTER_API_KEY && models),
    models,
    readerDaily: limit(env.AGENT_READER_DAILY, 10, 50),
    daily: limit(env.AGENT_DAILY, 200, 2_000),
    webDaily: limit(env.AGENT_WEB_DAILY, 15, 500),
  };
}
