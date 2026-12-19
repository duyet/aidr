import { resolveContributionOrigin } from "./contribution-origin.js";
import { nn } from "./d1-bind.js";
import { RATE_LIMIT_MESSAGES } from "./rate-limit.js";
import {
  canonicalSubmissionUrl,
  submitStory,
  validateSubmissionTitle,
  validateSubmissionUrl,
} from "./submissions.js";

export interface AppliedChange {
  lang: "vi" | "en";
  field: "title" | "summary";
  before: string | null;
  after: string;
}

function parseChanges(row: {
  applied_changes?: string | null;
  applied_text: string | null;
  field: string | null;
  lang: string | null;
}): AppliedChange[] {
  if (row.applied_changes) {
    try {
      const parsed = JSON.parse(row.applied_changes);
      if (Array.isArray(parsed)) return parsed as AppliedChange[];
    } catch {}
  }
  if (row.applied_text && (row.field === "title" || row.field === "summary")) {
    return [
      {
        lang: row.lang === "en" ? "en" : "vi",
        field: row.field,
        before: null,
        after: row.applied_text,
      },
    ];
  }
  return [];
}

export interface Contribution {
  kind: "suggestion" | "submission";
  id: string;
  item_id: string | null;
  item_title: string | null;
  url: string | null;
  field: "title" | "summary" | "auto" | null;
  lang: "vi" | "en" | null;
  text: string;
  applied_text: string | null;
  applied_changes: AppliedChange[];
  rating: number | null;
  review_note: string | null;
  status: string;
  created_at: number;
  reviewed_at: number | null;
  origin: string | null;
}

type ContributionRow = Omit<Contribution, "applied_changes"> & {
  applied_changes: string | null;
};

export interface ContributionCursor {
  created_at: number;
  id: string;
}

export interface ContributionPage {
  items: Contribution[];
  next: ContributionCursor | null;
}

const CONTRIBUTIONS_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

export async function listContributions(
  db: D1Database,
  userId: string,
  options: { before?: ContributionCursor | null; limit?: number } = {}
): Promise<ContributionPage> {
  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? CONTRIBUTIONS_PAGE_SIZE), 1),
    MAX_PAGE_SIZE
  );
  const before = options.before ?? null;
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT 'suggestion' AS kind, s.id, s.item_id, i.title AS item_title,
                NULL AS url, s.field, s.lang, s.suggestion AS text,
                s.applied_text, s.applied_changes, s.rating, s.review_note, s.status,
                s.created_at, s.reviewed_at, NULL AS origin
         FROM translation_suggestions s
         LEFT JOIN items i ON i.id = s.item_id
         WHERE s.user_id = ?
         UNION ALL
         SELECT 'submission' AS kind, id, item_id, title AS item_title,
                url, NULL AS field, NULL AS lang, COALESCE(note, title) AS text,
                NULL AS applied_text, NULL AS applied_changes, rating, review_note, status,
                created_at, NULL AS reviewed_at, origin
         FROM submissions
         WHERE user_id = ?
       )
       WHERE ? IS NULL OR created_at < ? OR (created_at = ? AND id < ?)
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
    .bind(
      nn(userId),
      nn(userId),
      nn(before?.created_at ?? null),
      nn(before?.created_at ?? null),
      nn(before?.created_at ?? null),
      nn(before?.id ?? null),
      limit + 1
    )
    .all<ContributionRow>();
  const rows = (results ?? []).map(
    ({ applied_changes, ...row }): Contribution => ({
      ...row,
      applied_changes:
        row.kind === "suggestion"
          ? parseChanges({ ...row, applied_changes })
          : [],
    })
  );
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    next:
      rows.length > limit && last
        ? { created_at: last.created_at, id: last.id }
        : null,
  };
}

export interface SuggestionStatusView {
  id: string;
  status: string;
  field: "title" | "summary" | "auto";
  lang: "vi" | "en";
  suggestion: string;
  applied_text: string | null;
  applied_changes: AppliedChange[];
  rating: number | null;
  review_note: string | null;
  reviewed_at: number | null;
}

export async function getOwnSuggestion(
  db: D1Database,
  userId: string,
  id: string
): Promise<SuggestionStatusView | null> {
  const row = await db
    .prepare(
      `SELECT id, status, field, COALESCE(lang, 'vi') AS lang, suggestion,
              applied_text, applied_changes, rating, review_note, reviewed_at
       FROM translation_suggestions
       WHERE id = ? AND user_id = ?`
    )
    .bind(nn(id), nn(userId))
    .first<
      Omit<SuggestionStatusView, "applied_changes"> & {
        applied_changes: string | null;
      }
    >();
  if (!row) return null;
  return { ...row, applied_changes: parseChanges(row) };
}

const ANONYMOUS_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RATE_LIMITED = new Set<string>(Object.values(RATE_LIMIT_MESSAGES));

export type ContributionPostError =
  | "invalid_body"
  | "invalid_url"
  | "invalid_anonymous_id"
  | "anonymous_id_required"
  | "already_submitted"
  | "rate_limited"
  | "rejected";

export function parseAnonymousId(
  value: unknown
):
  | { ok: true; id: string | null }
  | { ok: false; error: "invalid_anonymous_id" } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, id: null };
  }
  if (typeof value !== "string" || !ANONYMOUS_ID_RE.test(value)) {
    return { ok: false, error: "invalid_anonymous_id" };
  }
  return { ok: true, id: value.toLowerCase() };
}

export function classifySubmissionError(error: string): ContributionPostError {
  if (
    error === "url is not a valid URL" ||
    error === "url must be http(s)" ||
    error === "url must be a public http(s) URL"
  ) {
    return "invalid_url";
  }
  if (error === "story already exists" || error === "story already submitted") {
    return "already_submitted";
  }
  if (RATE_LIMITED.has(error)) return "rate_limited";
  return "rejected";
}

export async function linkAnonymousSubmissions(
  db: D1Database,
  anonymousId: string,
  userId: string
): Promise<void> {
  await db
    .prepare(
      `UPDATE submissions
       SET user_id = ?
       WHERE anonymous_id = ? AND user_id IS NULL`
    )
    .bind(nn(userId), nn(anonymousId))
    .run();
}

/** A share sheet title of 1–4 characters, or longer than the cap, is not a title. Drop it so the host name is used and the later crawl can replace it. */
function clientTitle(title: unknown): string {
  if (typeof title !== "string") return "";
  const trimmed = title.trim();
  if (!trimmed || validateSubmissionTitle(trimmed)) return "";
  return trimmed;
}

export async function submitContribution(
  db: D1Database,
  input: {
    url: unknown;
    /** The page title the client read, when it has one. */
    title?: unknown;
    anonymousId?: unknown;
    userId?: string | null;
    userName?: string | null;
    ip?: string | null;
    claimedOrigin?: unknown;
    clientHeader?: string | null;
  }
): Promise<
  { ok: true; id: string } | { ok: false; error: ContributionPostError }
> {
  const anonymous = parseAnonymousId(input.anonymousId);
  if (!anonymous.ok) return anonymous;
  const userId = input.userId?.trim() ? input.userId.trim() : null;
  if (!userId && !anonymous.id) {
    return { ok: false, error: "anonymous_id_required" };
  }
  if (typeof input.url !== "string" || validateSubmissionUrl(input.url)) {
    return { ok: false, error: "invalid_url" };
  }
  if (!canonicalSubmissionUrl(input.url)) {
    return { ok: false, error: "invalid_url" };
  }
  if (userId && anonymous.id) {
    await linkAnonymousSubmissions(db, anonymous.id, userId);
  }
  const source = resolveContributionOrigin({
    channel: "http",
    claimed: input.claimedOrigin,
    clientHeader: input.clientHeader,
  });
  const result = await submitStory(db, {
    url: input.url,
    title: clientTitle(input.title),
    userId: userId ?? undefined,
    userName: input.userName ?? undefined,
    ip: input.ip ?? undefined,
    anonymousId: anonymous.id,
    origin: source.origin,
    originDetail: source.detail,
  });
  if (result.ok) return result;
  return { ok: false, error: classifySubmissionError(result.error) };
}
