/**
 * The catch-up half of paper thumbnails. The dossier sweep reaches only the
 * top 8 papers by trend score and freezes each after 72 hours, so most papers
 * the catalog and the apps list never get a sweep. This step gives a picture
 * to the newest papers that have none: one arXiv HTML read for the figure
 * (3 seconds after the last arXiv request), then, with no figure, one HEAD of
 * the Hugging Face card, then the repo a dossier row already names. A paper
 * with a card but no figure is looked at again for 3 days, in case arXiv
 * renders its HTML later.
 */
import { normalizeArxivId } from "../../src/lib/paper.js";
import type { ThumbSource } from "../../src/lib/paper-thumb.js";
import { arxivGap, arxivHtmlUrl, type DossierDeps } from "./dossier.js";
import { FirecrawlGate, readSource, SubrequestBudget } from "./read-source.js";
import {
  firstArxivFigure,
  hfThumbExists,
  pickThumbnail,
  saveThumbnail,
} from "./thumbnail.js";

/** Papers looked at in one run: at most 3 subrequests each, one of them arXiv's. */
export const THUMBS_PER_RUN = 3;
export const THUMBS_STEP_MS = 20_000;
/** A paper listed longer ago than this is never looked at for the first time. */
export const THUMBS_FIRST_DAYS = 30;
/** A paper with no figure is looked at again, this often, until it is this old. */
export const THUMBS_RETRY_DAYS = 3;
export const THUMBS_RETRY_SEC = 6 * 3600;

const DAY_SEC = 86_400;
const utcDay = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);

interface Candidate {
  paper_id: string;
  hf_listed_on: string | null;
}

/**
 * Papers of paper of the day first, then the Hugging Face ones by upvotes.
 * "Never looked at" is a null `thumbnail_at`; "no figure yet" is a source
 * other than 'figure'. `paper_of_day` is read once: `ORDER BY EXISTS` scanned
 * that table per candidate (about 160k rows a run) because `paper_id` is not
 * its primary key.
 */
export const THUMB_CANDIDATES_SQL = `SELECT p.paper_id, p.hf_listed_on FROM papers p
LEFT JOIN (
  SELECT DISTINCT paper_id FROM paper_of_day WHERE paper_id IS NOT NULL
) d ON d.paper_id = p.paper_id
WHERE p.listed_on >= ?1
  AND (p.thumbnail_at IS NULL
    OR (COALESCE(p.thumbnail_source, '') <> 'figure'
      AND p.thumbnail_at < ?2 AND p.listed_on >= ?3))
ORDER BY (d.paper_id IS NOT NULL) DESC,
  p.hf_listed_on IS NOT NULL DESC, p.upvotes DESC, p.paper_id
LIMIT ?4`;

/** The code repo a dossier already found, from its Hugging Face or its repo row. */
async function knownRepo(
  db: D1Database,
  paperId: string
): Promise<string | null> {
  const { results } = await db
    .prepare(
      "SELECT kind, facts FROM paper_sources WHERE paper_id = ? AND kind IN ('hf', 'repo')"
    )
    .bind(paperId)
    .all<{ kind: string; facts: string }>();
  for (const row of results ?? []) {
    try {
      const facts = JSON.parse(row.facts) as {
        githubRepo?: string | null;
        repo?: string;
      };
      const repo = row.kind === "hf" ? facts.githubRepo : facts.repo;
      if (typeof repo === "string" && repo) return repo;
    } catch {}
  }
  return null;
}

export interface ThumbSweep {
  paperId: string;
  source: ThumbSource | null;
  subrequests: number;
}

export interface ThumbSweepResult {
  looked: number;
  found: number;
  swept: ThumbSweep[];
  notes: string[];
}

export interface ThumbSweepOptions {
  perRun?: number;
  stepMs?: number;
}

export async function sweepThumbnails(
  env: { DB: D1Database },
  nowMs: number,
  opts: ThumbSweepOptions = {},
  deps: DossierDeps = {}
): Promise<ThumbSweepResult> {
  const db = env.DB;
  const nowSec = Math.floor(nowMs / 1000);
  const t0 = (deps.now ?? Date.now)();
  const { results } = await db
    .prepare(THUMB_CANDIDATES_SQL)
    .bind(
      utcDay(nowSec - THUMBS_FIRST_DAYS * DAY_SEC),
      nowSec - THUMBS_RETRY_SEC,
      utcDay(nowSec - THUMBS_RETRY_DAYS * DAY_SEC),
      opts.perRun ?? THUMBS_PER_RUN
    )
    .all<Candidate>();
  const out: ThumbSweepResult = { looked: 0, found: 0, swept: [], notes: [] };
  for (const c of results ?? []) {
    if ((deps.now ?? Date.now)() - t0 > (opts.stepMs ?? THUMBS_STEP_MS)) {
      out.notes.push(`${c.paper_id} left for the next run: step time spent`);
      continue;
    }
    try {
      const arxivId = normalizeArxivId(c.paper_id);
      const budget = new SubrequestBudget(3);
      const ctx = { budget, firecrawl: new FirecrawlGate(undefined, 0, 0) };
      let figure: string | null = null;
      if (arxivId) {
        await arxivGap(deps);
        const url = arxivHtmlUrl(arxivId);
        const read = await readSource(url, ctx, {
          parse: (text) => {
            const found = firstArxivFigure(text, url);
            return found ? { figure: found } : null;
          },
        });
        figure = read.ok ? read.value.figure : null;
      }
      const thumb = await pickThumbnail({
        arxivId,
        figure,
        onHf: c.hf_listed_on !== null,
        repo: figure ? null : await knownRepo(db, c.paper_id),
        probeHf: () => hfThumbExists(arxivId as string, budget),
      });
      await saveThumbnail(db, c.paper_id, thumb, nowSec);
      out.looked += 1;
      if (thumb) out.found += 1;
      out.swept.push({
        paperId: c.paper_id,
        source: thumb?.source ?? null,
        subrequests: budget.used,
      });
    } catch (error) {
      out.notes.push(
        `${c.paper_id} failed: ${error instanceof Error ? error.message : "error"}`
      );
    }
  }
  return out;
}
