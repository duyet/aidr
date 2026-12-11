import { getBearerToken } from "@aidr/libs/workers-auth";
import { createFileRoute } from "@tanstack/react-router";
import { verifyClerkToken } from "../../../worker/admin/clerk.js";
import type { Env } from "../../../worker/types.js";
import {
  parseIfMatch,
  parsePrefsDoc,
  prefsEtag,
  readUserPrefs,
  type StoredPrefs,
  USER_PREFS_MAX_BODY_CHARS,
  writeUserPrefs,
} from "../../../worker/user-prefs.js";
import { resolveWorkerEnv } from "../../lib/system-api";

const NO_STORE = { "Cache-Control": "no-store" };

type HandlerArgs = { request: Request; context: any };

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

function body(stored: StoredPrefs) {
  return { ...stored.doc, updatedAt: stored.updatedAt };
}

function answer(stored: StoredPrefs): Response {
  return Response.json(body(stored), {
    headers: { ...NO_STORE, ETag: prefsEtag(stored.revision) },
  });
}

/** Env, the per-IP limit (before any token work), then the Clerk user. */
async function open(
  request: Request,
  context: unknown
): Promise<{ env: Env; userId: string } | Response> {
  const env = await resolveWorkerEnv<Env>(context);
  if (!env?.DB) return fail(503, "unavailable");
  const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (env.PREFS_LIMITER && !(await env.PREFS_LIMITER.limit({ key })).success) {
    return fail(429, "rate_limited");
  }
  const token = getBearerToken(request);
  const payload = token ? await verifyClerkToken(token, env) : null;
  if (!payload?.sub) return fail(401, "unauthorized");
  return { env, userId: payload.sub };
}

// The signed-in reader's preferences, for the iPhone app. A signed-out app
// never calls this. The app merges per field; the server keeps one document
// per account and refuses a write that did not read the latest revision.
export const Route = createFileRoute("/api/me/prefs")({
  server: {
    handlers: {
      GET: async ({ request, context }: HandlerArgs) => {
        try {
          const opened = await open(request, context);
          if (opened instanceof Response) return opened;
          const stored = await readUserPrefs(opened.env.DB, opened.userId);
          return stored ? answer(stored) : fail(404, "not_found");
        } catch (error) {
          console.error("prefs read:", error);
          return fail(500, "failed");
        }
      },
      PUT: async ({ request, context }: HandlerArgs) => {
        try {
          const opened = await open(request, context);
          if (opened instanceof Response) return opened;
          const { env, userId } = opened;
          const create = request.headers.get("If-None-Match")?.trim() === "*";
          const expected = parseIfMatch(request.headers.get("If-Match"));
          if (!create && expected === null) {
            return fail(428, "precondition_required");
          }
          const text = await request.text();
          if (text.length > USER_PREFS_MAX_BODY_CHARS) {
            return fail(413, "too_large");
          }
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            return fail(400, "invalid_body");
          }
          const now = Date.now();
          const parsed = parsePrefsDoc(json, now);
          if ("error" in parsed) return fail(400, parsed.error);
          const result = await writeUserPrefs(
            env.DB,
            userId,
            parsed.doc,
            create ? null : expected,
            now
          );
          if (result.ok) return answer(result.stored);
          if (result.reason === "deleted") return fail(410, "account_deleted");
          // The app merges what is stored now with its own and writes again.
          const current = await readUserPrefs(env.DB, userId);
          return Response.json(
            { error: "conflict", current: current ? body(current) : null },
            {
              status: 412,
              headers: current
                ? { ...NO_STORE, ETag: prefsEtag(current.revision) }
                : NO_STORE,
            }
          );
        } catch (error) {
          console.error("prefs write:", error);
          return fail(500, "failed");
        }
      },
    },
  },
});
