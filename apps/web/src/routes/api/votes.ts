import { createFileRoute } from "@tanstack/react-router";
import { verifyClerkToken } from "../../../worker/admin/clerk.js";
import { readTextCapped } from "../../../worker/request-body.js";
import type { Env } from "../../../worker/types.js";
import { isStoryId, listReaderVotes, setVote } from "../../../worker/votes.js";
import { idPrefixBinds, idPrefixPredicate } from "../../lib/story-queries";
import { resolveWorkerEnv } from "../../lib/system-api";

/**
 * A signed-in reader's like on the iPhone is a +1 vote, and taking the like
 * back clears it. A web downvote shows in the app as "not liked", and the app
 * never sends -1 (the route still accepts it). PUT sets the vote to the value
 * sent instead of toggling it, so a retried request cannot undo the reader's
 * choice. Votes need an account (a Clerk bearer token) so they cannot be
 * stuffed; anonymous likes stay on the phone.
 */

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_BODY_CHARS = 512;
const MAX_BODY_BYTES = 4 * MAX_BODY_CHARS;
const MAX_IDS = 90;

type HandlerArgs = { request: Request; context: any };

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

async function signIn(
  request: Request,
  context: unknown
): Promise<{ env: Env; userId: string } | Response> {
  const env = await resolveWorkerEnv<Env>(context);
  if (!env?.DB) return fail(503, "unavailable");
  const token = /^Bearer (.+)$/.exec(
    request.headers.get("Authorization") ?? ""
  )?.[1];
  const payload = token ? await verifyClerkToken(token, env) : null;
  if (!payload) return fail(401, "sign_in_required");
  if (
    env.VOTE_LIMITER &&
    !(await env.VOTE_LIMITER.limit({ key: payload.sub })).success
  ) {
    return fail(429, "rate_limited");
  }
  return { env, userId: payload.sub };
}

/** Full ids pass through; an 8 to 63 character prefix maps to the one
 * published story that starts with it. Sent id to full id; a prefix with no
 * match or several matches is left out. */
async function resolveIds(
  db: D1Database,
  sent: readonly string[]
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const prefixes = sent.filter((id) => id.length < 64);
  for (const id of sent) if (id.length === 64) resolved.set(id, id);
  if (prefixes.length === 0) return resolved;
  const clause = prefixes
    .map(() => `(${idPrefixPredicate("id")})`)
    .join(" OR ");
  const { results } = await db
    .prepare(`SELECT id FROM items WHERE (${clause}) AND +status = 'published'`)
    .bind(...prefixes.flatMap((p) => idPrefixBinds(p)))
    .all<{ id: string }>();
  for (const prefix of prefixes) {
    const hits = (results ?? []).filter((r) => r.id.startsWith(prefix));
    if (hits.length === 1) resolved.set(prefix, hits[0].id);
  }
  return resolved;
}

export const Route = createFileRoute("/api/votes")({
  server: {
    handlers: {
      PUT: async ({ request, context }: HandlerArgs) => {
        try {
          const auth = await signIn(request, context);
          if (auth instanceof Response) return auth;
          const text = await readTextCapped(request, MAX_BODY_BYTES);
          let body: { item_id?: unknown; value?: unknown } | null = null;
          try {
            body =
              text !== null && text.length <= MAX_BODY_CHARS
                ? JSON.parse(text)
                : null;
          } catch {}
          const sent = body?.item_id;
          const value = body?.value;
          if (typeof sent !== "string" || !isStoryId(sent)) {
            return fail(400, "invalid_item_id");
          }
          if (value !== 1 && value !== 0 && value !== -1) {
            return fail(400, "invalid_vote");
          }
          const full = (await resolveIds(auth.env.DB, [sent])).get(sent);
          if (!full) return fail(404, "not_found");
          const result = await setVote(auth.env.DB, {
            itemId: full,
            userId: auth.userId,
            desired: value,
          });
          if (!result.ok) return fail(404, "not_found");
          return Response.json(
            {
              item_id: full,
              my_vote: result.myVote,
              vote_net: result.voteNet,
            },
            { headers: NO_STORE }
          );
        } catch (error) {
          console.error("votes put:", error);
          return fail(500, "failed");
        }
      },
      GET: async ({ request, context }: HandlerArgs) => {
        try {
          const auth = await signIn(request, context);
          if (auth instanceof Response) return auth;
          const sent = [
            ...new Set(
              (new URL(request.url).searchParams.get("ids") ?? "")
                .split(",")
                .filter(Boolean)
            ),
          ];
          if (sent.length > MAX_IDS || !sent.every(isStoryId)) {
            return fail(400, "invalid_ids");
          }
          const resolved = await resolveIds(auth.env.DB, sent);
          const view = await listReaderVotes(auth.env.DB, auth.userId, [
            ...resolved.values(),
          ]);
          const votes: Record<string, number> = {};
          const nets: Record<string, number> = {};
          for (const [id, full] of resolved) {
            if (view.votes[full] !== undefined) votes[id] = view.votes[full];
            if (view.nets[full] !== undefined) nets[id] = view.nets[full];
          }
          return Response.json({ votes, nets }, { headers: NO_STORE });
        } catch (error) {
          console.error("votes get:", error);
          return fail(500, "failed");
        }
      },
    },
  },
});
