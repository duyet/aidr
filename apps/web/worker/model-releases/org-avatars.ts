/**
 * The Hugging Face avatar of an organization that has no curated mark
 * (logos.ts), resolved at ingest and kept in `hf_org_avatars` so no app
 * request ever reaches Hugging Face. The avatar URL is content-addressed
 * (`cdn-avatars.huggingface.co/.../<hash>.png`): it changes only when the
 * organization uploads a new picture, which the refresh window picks up.
 */
import { fetchWithSafeRedirects } from "../enrich.js";
import { SOURCE_USER_AGENT } from "../sources/http.js";
import { labOf } from "./logos.js";

/** A stored avatar is looked up again, and a miss retried, after this long. */
export const ORG_AVATAR_REFRESH_SEC = 14 * 86400;
/** Organizations resolved per ingest run: a first run catches up over a few. */
export const ORG_AVATAR_RESOLVE_LIMIT = 20;
/** Only organizations with a model released in this window are looked up. */
const ORG_AVATAR_WINDOW_SEC = 30 * 86400;
/** Rows read per run before the curated labs are set aside. */
const CANDIDATE_ROWS = 200;
const AVATAR_API = "https://huggingface.co/api/organizations";

/** Organizations of recent Hugging Face models with no avatar row, or a stale one. */
export const STALE_ORGS_SQL = `SELECT lower(m.org) AS org
FROM model_releases m
LEFT JOIN hf_org_avatars a ON a.org = lower(m.org)
WHERE m.weights_url LIKE 'https://huggingface.co/%'
  AND m.released_at >= ?
  AND (a.org IS NULL OR a.checked_at < ?)
GROUP BY lower(m.org)
ORDER BY MAX(m.released_at) DESC
LIMIT ?`;

export const UPSERT_ORG_AVATAR_SQL = `INSERT INTO hf_org_avatars (org, avatar_url, checked_at) VALUES (?, ?, ?)
ON CONFLICT(org) DO UPDATE SET avatar_url = excluded.avatar_url, checked_at = excluded.checked_at`;

/**
 * The avatar URL of a Hugging Face organization, `null` when Hugging Face
 * has no such organization (404: a person or a deleted account). Throws on
 * anything else, so a Hugging Face outage is not stored as "no avatar".
 */
export async function fetchOrgAvatar(
  org: string,
  fetcher: typeof fetchWithSafeRedirects = fetchWithSafeRedirects
): Promise<string | null> {
  const res = await fetcher(`${AVATAR_API}/${encodeURIComponent(org)}/avatar`, {
    signal: AbortSignal.timeout(8_000),
    headers: { Accept: "application/json", "User-Agent": SOURCE_USER_AGENT },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`hf avatar ${org} returned ${res.status}`);
  const body = (await res.json()) as { avatarUrl?: unknown };
  const url = typeof body.avatarUrl === "string" ? body.avatarUrl : "";
  return url.startsWith("https://cdn-avatars.huggingface.co/") ? url : null;
}

/**
 * Resolves up to `limit` organizations that have none stored (or a stale
 * row) and writes each answer. Stops at the first Hugging Face failure and
 * writes nothing for it, so the next run asks again. Returns how many rows
 * were written.
 */
export async function resolveOrgAvatars(
  db: D1Database,
  nowSec: number,
  opts: {
    limit?: number;
    fetcher?: typeof fetchWithSafeRedirects;
  } = {}
): Promise<number> {
  const limit = opts.limit ?? ORG_AVATAR_RESOLVE_LIMIT;
  const { results } = await db
    .prepare(STALE_ORGS_SQL)
    .bind(
      nowSec - ORG_AVATAR_WINDOW_SEC,
      nowSec - ORG_AVATAR_REFRESH_SEC,
      CANDIDATE_ROWS
    )
    .all<{ org: string }>();
  const orgs = (results ?? [])
    .map((r) => r.org)
    .filter((org) => !labOf(org))
    .slice(0, limit);
  const upsert = db.prepare(UPSERT_ORG_AVATAR_SQL);
  const rows: D1PreparedStatement[] = [];
  try {
    for (const org of orgs) {
      const url = await fetchOrgAvatar(org, opts.fetcher);
      rows.push(upsert.bind(org, url, nowSec));
    }
  } catch (error) {
    console.warn(
      "hf-org-avatars:",
      error instanceof Error ? error.message : error
    );
  }
  if (rows.length > 0) await db.batch(rows);
  return rows.length;
}
