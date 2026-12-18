import type { Env } from "../../types.js";
import { type HandlerError, writeAudit } from "./common.js";

export async function listPendingSuggestions(
  env: Env,
  limitParam?: string | null
) {
  const limit = Math.min(
    Math.max(Number.parseInt(limitParam ?? "50", 10) || 50, 1),
    100
  );
  const { results } = await env.DB.prepare(
    `SELECT id, item_id, lang, field, suggestion, user_name, rating, review_note, created_at, status
     FROM translation_suggestions
     WHERE status IN ('pending', 'needs_review')
     ORDER BY created_at ASC
     LIMIT ${limit}`
  ).all();
  return { suggestions: results ?? [] };
}

export async function listPendingSubmissions(
  env: Env,
  limitParam?: string | null
) {
  const limit = Math.min(
    Math.max(Number.parseInt(limitParam ?? "50", 10) || 50, 1),
    100
  );
  const { results } = await env.DB.prepare(
    `SELECT id, url, title, note, user_name, rating, created_at, status, review_attempts, origin, origin_detail
     FROM submissions
     WHERE status = 'pending'
     ORDER BY created_at ASC
     LIMIT ${limit}`
  ).all();
  return { submissions: results ?? [] };
}

export async function decideSuggestion(
  env: Env,
  body: { id?: string; action?: string }
): Promise<{ ok: true } | HandlerError> {
  const id = body.id;
  const action = body.action;
  if (!id || (action !== "approve" && action !== "reject")) {
    return { error: "id and action (approve|reject) required", status: 400 };
  }
  const { approveSuggestionById, rejectSuggestionById } = await import(
    "../../suggestions.js"
  );
  const result =
    action === "approve"
      ? await approveSuggestionById(env, id)
      : await rejectSuggestionById(env, id);
  if (!result.ok) return { error: result.error, status: 404 };
  await writeAudit(env, `suggestions.${action}`, id);
  return { ok: true };
}

export async function listTranslationKnowledge(
  env: Env,
  status?: string | null
) {
  const { listKnowledge } = await import("../../translation-knowledge.js");
  return listKnowledge(env, status);
}

export async function decideTranslationKnowledge(
  env: Env,
  body: { id?: string; status?: string }
): Promise<{ ok: true } | HandlerError> {
  const { id, status } = body;
  if (
    !id ||
    (status !== "active" && status !== "pending" && status !== "disabled")
  ) {
    return {
      error: "id and status (active|pending|disabled) required",
      status: 400,
    };
  }
  const { setKnowledgeStatus } = await import("../../translation-knowledge.js");
  if (!(await setKnowledgeStatus(env, id, status))) {
    return { error: "not found", status: 404 };
  }
  await writeAudit(env, `knowledge.${status}`, id);
  return { ok: true };
}

export async function decideSubmission(
  env: Env,
  body: { id?: string; action?: string }
): Promise<{ ok: true } | HandlerError> {
  const id = body.id;
  const action = body.action;
  if (!id || (action !== "approve" && action !== "reject")) {
    return { error: "id and action (approve|reject) required", status: 400 };
  }
  const { acceptSubmissionById, rejectSubmissionById } = await import(
    "../../submissions.js"
  );
  const result =
    action === "approve"
      ? await acceptSubmissionById(env, id)
      : await rejectSubmissionById(env, id);
  if (!result.ok) return { error: result.error, status: 404 };
  await writeAudit(env, `submissions.${action}`, id);
  return { ok: true };
}
