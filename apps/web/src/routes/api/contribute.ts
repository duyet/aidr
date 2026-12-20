import { getBearerToken } from "@aidr/libs/workers-auth";
import { createFileRoute } from "@tanstack/react-router";
import {
  type ClerkPayload,
  verifyClerkToken,
} from "../../../worker/admin/clerk.js";
import {
  type ContributionPostError,
  submitContribution,
} from "../../../worker/contributions.js";
import { readTextCapped } from "../../../worker/request-body.js";
import type { Env } from "../../../worker/types.js";
import { resolveWorkerEnv } from "../../lib/system-api";
import { CLIENT_HEADER } from "../../lib/usage";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BODY_CHARS = 4096;

type HandlerArgs = { request: Request; context: any };

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

function statusFor(error: ContributionPostError): number {
  if (error === "already_submitted") return 409;
  if (error === "rate_limited") return 429;
  return 400;
}

function userName(payload: ClerkPayload): string | null {
  const name = payload.name?.trim();
  if (name) return name;
  const username = payload.username?.trim();
  return username || null;
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export const Route = createFileRoute("/api/contribute")({
  server: {
    handlers: {
      POST: async ({ request, context }: HandlerArgs) => {
        try {
          const env = await resolveWorkerEnv<Env>(context);
          if (!env?.DB) return fail(503, "unavailable");
          const text = await readTextCapped(request, MAX_BODY_CHARS * 4);
          if (text === null || text.length > MAX_BODY_CHARS) {
            return fail(400, "invalid_body");
          }
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            return fail(400, "invalid_body");
          }
          const body = record(json);
          if (!body) return fail(400, "invalid_body");
          const token = getBearerToken(request);
          const payload = token ? await verifyClerkToken(token, env) : null;
          const result = await submitContribution(env.DB, {
            url: body.url,
            title: body.title,
            anonymousId: body.anonymous_id,
            userId: payload?.sub ?? null,
            userName: payload ? userName(payload) : null,
            ip: request.headers.get("CF-Connecting-IP"),
            claimedOrigin: body.origin,
            clientHeader: request.headers.get(CLIENT_HEADER),
          });
          if (!result.ok) return fail(statusFor(result.error), result.error);
          return Response.json({ id: result.id }, { headers: NO_STORE });
        } catch (error) {
          console.error("contribute:", error);
          return fail(500, "failed");
        }
      },
    },
  },
});
