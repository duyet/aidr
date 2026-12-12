import { MAIL_FONTS } from "./mail-font";
import { MAIL_FORMATS } from "./mail-format";
import type { PublicDigest } from "./public-queries";
import {
  boundSearchResult,
  exceedsReadResultBound,
  PUBLIC_READ_RESULT_MAX_BYTES,
  projectDigestBullets,
  projectSearchResult,
} from "./public-read-results";
import {
  coerceToolArguments,
  GET_AI_DIGEST,
  GET_DAY_EDITION,
  GET_STORY,
  LATEST_AI_NEWS,
  PUBLIC_READ_TOOLS,
  type PublicReadToolName,
  SEARCH_NEWS,
  type Validated,
  validateGetAiDigest,
  validateGetDayEdition,
  validateGetStory,
  validateLatestAiNews,
  validateSearchNews,
} from "./public-read-tools";
import { STORY_MARKDOWN_MAX_RESPONSE_BYTES } from "./story-markdown";
import type { FeedResponse } from "./types";

export const WEBMCP_TOOLS = PUBLIC_READ_TOOLS;

const VALIDATORS = {
  [LATEST_AI_NEWS]: validateLatestAiNews,
  [SEARCH_NEWS]: validateSearchNews,
  [GET_STORY]: validateGetStory,
  [GET_AI_DIGEST]: validateGetAiDigest,
  [GET_DAY_EDITION]: validateGetDayEdition,
} as const satisfies Record<
  PublicReadToolName,
  (args: Record<string, unknown>) => Validated<unknown>
>;

export interface WebMcpToolRegistration {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
  execute: (args: unknown) => Promise<unknown>;
}

export interface WebMcpModelContext {
  registerTool(tool: WebMcpToolRegistration): unknown;
  provideContext?(context: unknown): unknown;
}

export interface WebMcpCapableDocument {
  modelContext?: WebMcpModelContext;
}

export function webmcpContext(
  doc?: WebMcpCapableDocument | null
): WebMcpModelContext | null {
  const candidate =
    doc ??
    (typeof document === "undefined"
      ? null
      : (document as unknown as WebMcpCapableDocument));
  const context = candidate?.modelContext;
  return context && typeof context.registerTool === "function" ? context : null;
}

type ToolOutcome = { ok: true; value: unknown } | { ok: false; error: string };

async function fetchJson(path: string): Promise<ToolOutcome> {
  let response: Response;
  try {
    response = await fetch(path, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: "the request could not be completed." };
  }
  if (!response.ok) {
    return { ok: false, error: `the read failed (HTTP ${response.status}).` };
  }
  const text = await response.text();
  if (exceedsReadResultBound(text)) {
    return {
      ok: false,
      error: "the response exceeded the public read bound and was refused.",
    };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: "the response was not valid JSON." };
  }
}

async function fetchText(
  path: string,
  maxBytes: number = STORY_MARKDOWN_MAX_RESPONSE_BYTES
): Promise<ToolOutcome> {
  let response: Response;
  try {
    response = await fetch(path, {
      headers: { accept: "text/markdown" },
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: "the request could not be completed." };
  }
  if (response.status === 409) {
    return {
      ok: false,
      error:
        "ambiguous story id: that prefix matches more than one published " +
        "story. Use a longer prefix.",
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      error: `the read failed (HTTP ${response.status}).`,
    };
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return {
      ok: false,
      error: "the Markdown representation exceeded the read bound.",
    };
  }
  return { ok: true, value: text };
}

function withLang(path: string, lang: "en" | "vi"): string {
  return `${path}?lang=${lang}`;
}

export async function runWebMcpTool(
  name: PublicReadToolName,
  rawArgs: unknown
): Promise<ToolOutcome> {
  const args = coerceToolArguments(rawArgs);
  if (!args.ok) return { ok: false, error: args.error };
  const validated = VALIDATORS[name](args.value);
  if (!validated.ok) return { ok: false, error: validated.error };

  switch (name) {
    case LATEST_AI_NEWS: {
      const { lang } = validated.value as { lang: "en" | "vi" };
      return fetchJson(withLang("/api/public", lang));
    }
    case GET_AI_DIGEST: {
      const { lang } = validated.value as { lang: "en" | "vi" };
      const digest = await fetchJson(withLang("/api/public", lang));
      if (!digest.ok) return digest;
      return {
        ok: true,
        value: projectDigestBullets(digest.value as PublicDigest, lang),
      };
    }
    case SEARCH_NEWS: {
      const args = validated.value as {
        lang: "en" | "vi";
        q?: string;
        days?: number;
        category?: string;
        before?: string;
      };
      const query = new URLSearchParams({ lang: args.lang });
      if (args.q !== undefined) query.set("q", args.q);
      if (args.days !== undefined) query.set("days", String(args.days));
      if (args.category !== undefined) query.set("category", args.category);
      if (args.before !== undefined) query.set("before", args.before);
      const feed = await fetchJson(`/api/feed?${query.toString()}`);
      if (!feed.ok) return feed;
      return boundSearchResult(
        projectSearchResult(feed.value as FeedResponse, args.lang)
      );
    }
    case GET_STORY: {
      const { id, lang } = validated.value as {
        id: string;
        lang: "en" | "vi";
      };
      const markdown = await fetchText(
        withLang(`/api/story/${encodeURIComponent(id)}.md`, lang)
      );
      if (!markdown.ok) return markdown;
      return { ok: true, value: { id, lang, markdown: markdown.value } };
    }
    case GET_DAY_EDITION: {
      const { date, lang } = validated.value as {
        date: string;
        lang: "en" | "vi";
      };
      const markdown = await fetchText(
        withLang(`/date/${date}.md`, lang),
        PUBLIC_READ_RESULT_MAX_BYTES
      );
      if (!markdown.ok) return markdown;
      return { ok: true, value: { date, lang, markdown: markdown.value } };
    }
  }
}

function makeExecute(name: PublicReadToolName) {
  return async (args: unknown) => {
    const result = await runWebMcpTool(name, args);
    if (result.ok) return result.value;
    throw new Error(result.error);
  };
}

let registrations: WebMcpToolRegistration[] | null = null;

export function webmcpToolRegistrations(): WebMcpToolRegistration[] {
  registrations ??= WEBMCP_TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: { ...tool.annotations },
    execute: makeExecute(tool.name),
  }));
  return registrations;
}

export function registerWebmcpTools(
  doc?: WebMcpCapableDocument | null
): number {
  const context = webmcpContext(doc);
  if (!context) return 0;
  let registered = 0;
  for (const tool of webmcpToolRegistrations()) {
    try {
      context.registerTool(tool);
      registered += 1;
    } catch {}
  }
  return registered;
}

export interface WebMcpFormAnnotation {
  id: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
  agentCallable: boolean;
  reason?: string;
}

export const WEBMCP_FORM_ANNOTATIONS: readonly WebMcpFormAnnotation[] = [
  {
    id: "submit-story",
    name: "submit_story",
    description:
      "Submit an AI/tech story to aidr for AI review. Requires the signed-in user's Clerk session; an agent without one cannot complete it.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The article's canonical URL." },
        title: { type: "string", minLength: 5 },
        note: {
          type: "string",
          description: "Why it matters. Free text from the submitter.",
        },
      },
      required: ["url", "title"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      consequentialHint: true,
      untrustedContentHint: true,
      openWorldHint: true,
    },
    agentCallable: true,
  },
  {
    id: "subscribe-email",
    name: "subscribe_email",
    description:
      "Subscribe an email address to the AI;DR digest: daily, or weekly on a chosen weekday (0 = Sunday … 6 = Saturday), with 3, 5, or 10 stories. Sends no message from the browser; the confirmation flow is the site's.",
    inputSchema: {
      type: "object",
      properties: {
        email: { type: "string", format: "email" },
        lang: { type: "string", enum: ["en", "vi"] },
        digest_size: { type: "integer", enum: [3, 5, 10], default: 5 },
        mail_format: {
          type: "string",
          enum: [...MAIL_FORMATS],
          default: "design",
        },
        mail_font: {
          type: "string",
          enum: [...MAIL_FONTS],
          default: "sans",
        },
        frequency: {
          type: "string",
          enum: ["daily", "weekly"],
          default: "daily",
        },
        weekly_day: { type: "integer", minimum: 0, maximum: 6, default: 1 },
      },
      required: ["email"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      consequentialHint: true,
      untrustedContentHint: false,
      openWorldHint: false,
    },
    agentCallable: true,
  },
  {
    id: "sign-in",
    name: "sign_in",
    description:
      "Clerk sign-in. NOT registered as an agent-callable tool: exposing a password field to an agent is a credential-harvesting primitive.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: false, consequentialHint: true },
    agentCallable: false,
    reason:
      "Credential form. An agent-callable schema over a password field is a credential-harvesting primitive, so it is never registered.",
  },
  {
    id: "story-suggest",
    name: "suggest_story_edit",
    description:
      "Suggest a title or summary correction on a story. Requires the signed-in Clerk session, so it shares the sign-in credential boundary.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: false, consequentialHint: true },
    agentCallable: false,
    reason:
      "Requires a Clerk session token. Not registered as a tool; the same submit path is reachable with a Bearer token per auth.md.",
  },
];

export function webmcpForm(id: string): WebMcpFormAnnotation {
  const form = WEBMCP_FORM_ANNOTATIONS.find((entry) => entry.id === id);
  if (!form) throw new Error(`no WebMCP form annotation named "${id}"`);
  return form;
}

export function formAnnotationAttributes(
  form: WebMcpFormAnnotation
): Record<string, string> {
  return {
    "data-webmcp-form": form.id,
    "data-webmcp-tool": form.name,
    "data-webmcp-agent-callable": String(form.agentCallable),
    "data-webmcp-annotations": JSON.stringify(form.annotations),
  };
}
