import { getBearerToken } from "@aidr/libs/workers-auth";
import { verifyClerkToken } from "../admin/clerk.js";
import { readTextCapped } from "../request-body.js";
import type { Env } from "../types.js";
import { isStoryId } from "../votes.js";
import {
  AGENT_CONSENT_VERSION,
  agentConfig,
  QUESTION_MAX_CHARS,
} from "./config.js";
import type { AskFailure, DeleteTarget } from "./object.js";

/**
 * `/api/me/agent` and `/api/me/agent/history`. Every call needs a verified
 * Clerk session token, and the object it reaches is named by that token's
 * user id, never by anything in the request. History and deletion keep
 * working while the agent is switched off.
 */

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 4_096;

const FAILURE_STATUS: Record<AskFailure, number> = {
  disabled: 403,
  not_found: 404,
  account_deleted: 410,
  busy: 409,
  reader_limit: 429,
  daily_limit: 429,
  failed: 502,
};

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

function ok(body: unknown): Response {
  return Response.json(body, { headers: NO_STORE });
}

type Agent = ReturnType<NonNullable<Env["STORY_AGENT"]>["get"]>;

interface Reader {
  env: Env;
  userId: string;
  agent: Agent | null;
}

async function open(
  request: Request,
  env: Env | undefined
): Promise<Reader | Response> {
  if (!env?.DB) return fail(503, "unavailable");
  const token = getBearerToken(request);
  const userId = token ? (await verifyClerkToken(token, env))?.sub : null;
  if (!userId) return fail(401, "sign_in_required");
  const key = `agent:${userId}`;
  if (env.PREFS_LIMITER && !(await env.PREFS_LIMITER.limit({ key })).success) {
    return fail(429, "rate_limited");
  }
  const space = env.STORY_AGENT;
  return {
    env,
    userId,
    agent: space ? space.get(space.idFromName(userId)) : null,
  };
}

async function guarded(
  request: Request,
  env: Env | undefined,
  work: (reader: Reader) => Promise<Response>
): Promise<Response> {
  try {
    const reader = await open(request, env);
    return reader instanceof Response ? reader : await work(reader);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "agent.request_failed",
        error: error instanceof Error ? error.name : "unknown",
      })
    );
    return fail(500, "failed");
  }
}

export function agentStatus(request: Request, env: Env | undefined) {
  return guarded(request, env, async ({ env, agent }) => {
    const config = agentConfig(env);
    const on = config.enabled && agent !== null;
    return ok({
      enabled: on,
      consent_version: AGENT_CONSENT_VERSION,
      web_search: on && Boolean(env.FIRECRAWL_API_KEY) && config.webDaily > 0,
      question_max_chars: QUESTION_MAX_CHARS,
      limit: config.readerDaily,
      remaining: on ? await agent.remaining() : 0,
    });
  });
}

export function agentAsk(request: Request, env: Env | undefined) {
  return guarded(request, env, async ({ env, agent, userId }) => {
    if (!agentConfig(env).enabled || !agent) return fail(403, "disabled");
    const text = await readTextCapped(request, MAX_BODY_BYTES);
    if (text === null) return fail(413, "too_large");
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(text);
    } catch {}
    if (body?.consent !== AGENT_CONSENT_VERSION) {
      return fail(403, "consent_required");
    }
    const { story_id: storyId, lang } = body;
    if (typeof storyId !== "string" || !isStoryId(storyId)) {
      return fail(400, "invalid_story_id");
    }
    if (lang !== "en" && lang !== "vi") return fail(400, "invalid_lang");
    const question =
      typeof body.question === "string" ? body.question.trim() : "";
    if (!question || question.length > QUESTION_MAX_CHARS) {
      return fail(400, "invalid_question");
    }
    const result = await agent.ask({ userId, storyId, question, lang });
    if (result.ok) {
      return ok({ messages: result.messages, remaining: result.remaining });
    }
    return Response.json(
      { error: result.error, remaining: result.remaining },
      { status: FAILURE_STATUS[result.error], headers: NO_STORE }
    );
  });
}

export function agentHistory(request: Request, env: Env | undefined) {
  return guarded(request, env, async ({ agent }) => {
    const story = new URL(request.url).searchParams.get("story");
    if (story !== null && !isStoryId(story)) {
      return fail(400, "invalid_story_id");
    }
    if (!agent) return fail(503, "unavailable");
    return ok(
      story === null
        ? await agent.overview()
        : { messages: await agent.messages(story) }
    );
  });
}

/** Exactly one of `story`, `note` or `all=1`: a mistyped name must not delete
 * everything. */
function deleteTarget(params: URLSearchParams): DeleteTarget | null {
  const entries = [...params];
  if (entries.length !== 1) return null;
  const [name, value] = entries[0];
  if (name === "all" && value === "1") return { kind: "all" };
  if (name === "story" && isStoryId(value)) return { kind: "story", id: value };
  if (name === "note" && /^[1-9]\d{0,14}$/.test(value)) {
    return { kind: "note", id: Number(value) };
  }
  return null;
}

export function agentDelete(request: Request, env: Env | undefined) {
  return guarded(request, env, async ({ agent }) => {
    const target = deleteTarget(new URL(request.url).searchParams);
    if (!target) return fail(400, "invalid_target");
    if (!agent) return fail(503, "unavailable");
    await agent.remove(target);
    return ok({ deleted: true });
  });
}
