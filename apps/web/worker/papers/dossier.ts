/**
 * The paper dossier (DESIGN.md §6, unit 3): one sweep reads the public sources
 * of a paper, at most 8 subrequests, and the step stores what they said in
 * `paper_sources` so the deck step reads D1 and not the web.
 *
 * Order of spending, so a spent budget costs the least useful source:
 *   1. Hugging Face paper and paperswithcode.co paper (JSON, together)
 *   2. arXiv full text and the repo README, together. Each asks Firecrawl
 *      first (the PDF, the GitHub page) and fetches only when that misses
 *   3. the X thread an author posted, when a link to it is known, and one
 *      Hugging Face model card that cites the paper (together)
 *   4. the paper's thumbnail: the first figure of the full text (no request),
 *      else one HEAD of its Hugging Face card, else its repo's card
 * The full text is parsed for its size, hash and headings and dropped.
 */
import { normalizeArxivId } from "../../src/lib/paper.js";
import type {
  PaperSource,
  SourceFacts,
  SourceKind,
} from "../../src/lib/paper-source.js";
import { SOURCE_KINDS } from "../../src/lib/paper-source.js";
import type { PaperThumb, ThumbSource } from "../../src/lib/paper-thumb.js";
import { reserveUsage, usageToday } from "../semantic/usage.js";
import {
  arxivFullText,
  type FullText,
  fullTextFacts,
  markdownFullText,
  nextDossierDue,
  parseFxThread,
  parseHfPaper,
  parseModelCard,
  parsePwcPaper,
  parseReadme,
  pwcSourceRepo,
  pwcThreadIds,
  usableFullText,
  xStatusIds,
} from "./dossier-parse.js";
import {
  FirecrawlGate,
  jsonParser,
  type MissReason,
  PAPER_SUBREQUESTS_MAX,
  type ReadContext,
  readSource,
  SubrequestBudget,
} from "./read-source.js";
import {
  firstArxivFigure,
  hfThumbExists,
  pickThumbnail,
  saveThumbnail,
} from "./thumbnail.js";
import { recordTrendDay } from "./trend-day.js";
import { loadTrendCandidates, paperPool } from "./trend-load.js";

/** The papers by trend score that a sweep looks at. */
export const DOSSIER_POOL = 8;
/** Due papers swept in one run (DESIGN.md §6: 3 papers, 24 subrequests). */
export const DOSSIER_PER_RUN = 3;
/** Subrequests the paper steps spend in one run: the dossier's papers at their cap. The deck step reads its full text from what the sweep left. */
export const DOSSIER_RUN_SUBREQUESTS = DOSSIER_PER_RUN * PAPER_SUBREQUESTS_MAX;
/** Firecrawl scrapes in one run, and in one UTC day. */
export const FIRECRAWL_RUN_MAX = 2;
export const FIRECRAWL_DAY_MAX = 20;
/** No new paper starts after this much wall time, so the step stays inside the run's budget. */
export const DOSSIER_STEP_MS = 20_000;
/** arXiv asks for 3 seconds between requests. */
export const ARXIV_GAP_MS = 3_000;
const RETRY_AFTER_SEC = 3600;

export interface PaperRef {
  paperId: string;
  arxivId: string | null;
  /** paperswithcode.co's own id, for a paper with no arXiv id. */
  pwcId?: string | null;
  /** Names to match an X account against, when Hugging Face lists none. */
  authors: string[];
  /** X post ids known by hand or from an earlier sweep. */
  xPostIds?: string[];
}

export interface DossierRow {
  kind: SourceKind;
  url: string;
  via: PaperSource["via"];
  status: number;
  facts: SourceFacts;
  /** The X thread came from a hand-attached id, not from a link a source made. */
  attached?: boolean;
}

export interface KindOutcome {
  found: number;
  /** Why nothing was found, or a note on what was. */
  note: string | null;
}

export interface Dossier {
  paperId: string;
  rows: DossierRow[];
  coverage: Record<SourceKind, KindOutcome>;
  /** The picture the paper wears, or null when the clients draw the tile. */
  thumbnail: PaperThumb | null;
  subrequests: number;
  firecrawl: number;
  ms: number;
}

export interface DossierDeps {
  /** Waits; tests pass a no-op. */
  pace?: (ms: number) => Promise<void>;
  now?: () => number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let lastArxivAt = 0;

export async function arxivGap(deps: DossierDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const wait = lastArxivAt + ARXIV_GAP_MS - now();
  if (wait > 0) await (deps.pace ?? sleep)(wait);
  lastArxivAt = now();
}

const hfPaperUrl = (id: string) => `https://huggingface.co/papers/${id}`;
export const arxivHtmlUrl = (id: string) => `https://arxiv.org/html/${id}`;
const arxivPdfUrl = (id: string) => `https://arxiv.org/pdf/${id}`;

export interface FullTextRead {
  url: string;
  via: PaperSource["via"];
  text: FullText;
}

/**
 * The arXiv HTML of a paper as sections and captions, or a miss. The deck step
 * calls it at deck time; a sweep calls it and keeps only the facts.
 */
export async function readFulltext(
  arxivId: string,
  ctx: ReadContext,
  deps: DossierDeps = {}
): Promise<
  | { ok: true; read: FullTextRead; status: number }
  | { ok: false; reason: MissReason; status: number | null }
> {
  await arxivGap(deps);
  const res = await readSource(arxivHtmlUrl(arxivId), ctx, {
    parse: (text) => {
      const html = arxivFullText(text);
      if (usableFullText(html))
        return {
          ...html,
          figure: firstArxivFigure(text, arxivHtmlUrl(arxivId)),
        };
      const md = markdownFullText(text);
      return usableFullText(md) ? md : null;
    },
    fallback: { url: arxivPdfUrl(arxivId), onNotFound: true },
  });
  if (!res.ok) return res;
  return {
    ok: true,
    status: res.status,
    read: {
      url: res.via === "fetch" ? arxivHtmlUrl(arxivId) : arxivPdfUrl(arxivId),
      via: res.via,
      text: res.value,
    },
  };
}

function emptyCoverage(): Record<SourceKind, KindOutcome> {
  return Object.fromEntries(
    SOURCE_KINDS.map((k) => [k, { found: 0, note: "not tried" }])
  ) as Record<SourceKind, KindOutcome>;
}

/** Reads every source of one paper. Never throws for a source that fails: the miss is in `coverage`. */
export async function gatherDossier(
  ref: PaperRef,
  firecrawl: FirecrawlGate,
  deps: DossierDeps = {},
  budgetMax?: number
): Promise<Dossier> {
  const started = (deps.now ?? Date.now)();
  const budget = new SubrequestBudget(budgetMax);
  const ctx: ReadContext = { budget, firecrawl };
  const firecrawlBefore = firecrawl.used;
  const rows: DossierRow[] = [];
  const coverage = emptyCoverage();
  const found = (row: DossierRow, note: string | null = null) => {
    rows.push(row);
    coverage[row.kind] = { found: coverage[row.kind].found + 1, note };
  };
  const missed = (
    kind: SourceKind,
    reason: MissReason | string,
    status?: number | null
  ) => {
    if (coverage[kind].found === 0)
      coverage[kind] = {
        found: 0,
        note:
          reason === "budget"
            ? "skipped: budget"
            : `${reason}${status ? ` ${status}` : ""}`,
      };
  };

  // 1. Hugging Face and paperswithcode.co, together.
  let pwcBody: unknown = null;
  const [hfRead, pwcRead] = await Promise.all([
    ref.arxivId
      ? readSource(`https://huggingface.co/api/papers/${ref.arxivId}`, ctx, {
          parse: jsonParser(parseHfPaper),
          headers: { Accept: "application/json" },
        })
      : null,
    ref.arxivId || ref.pwcId
      ? readSource(
          `https://paperswithcode.co/api/v1/papers/${ref.arxivId ?? ref.pwcId}`,
          ctx,
          {
            parse: jsonParser((body) => {
              const facts = parsePwcPaper(body);
              if (facts) pwcBody = body;
              return facts;
            }),
            headers: { Accept: "application/json" },
          }
        )
      : null,
  ]);
  let hf: Extract<SourceFacts, { kind: "hf" }> | null = null;
  let pwc: Extract<SourceFacts, { kind: "pwc" }> | null = null;
  if (hfRead?.ok) {
    hf = hfRead.value;
    found({
      kind: "hf",
      url: hfPaperUrl(ref.arxivId as string),
      via: hfRead.via,
      status: hfRead.status,
      facts: hf,
    });
  } else missed("hf", hfRead?.reason ?? "no arXiv id", hfRead?.status);
  if (pwcRead?.ok) {
    pwc = pwcRead.value;
    found({
      kind: "pwc",
      url: `https://paperswithcode.co/paper/${ref.arxivId ?? ref.pwcId}`,
      via: pwcRead.via,
      status: pwcRead.status,
      facts: pwc,
    });
  } else missed("pwc", pwcRead?.reason ?? "no id", pwcRead?.status);
  const authors = hf?.authors.length
    ? hf.authors
    : pwc?.authors.length
      ? pwc.authors
      : ref.authors;

  // 2. The full text and the README, together.
  const repo = hf?.githubRepo ?? (pwcBody ? pwcSourceRepo(pwcBody) : null);
  const [fullRead, repoRead] = await Promise.all([
    ref.arxivId ? readFulltext(ref.arxivId, ctx, deps) : null,
    repo
      ? readSource(
          `https://raw.githubusercontent.com/${repo}/HEAD/README.md`,
          ctx,
          {
            parse: (text) => parseReadme(text, repo, hf?.githubStars ?? 0),
            fallback: { url: `https://github.com/${repo}` },
          }
        )
      : null,
  ]);
  if (fullRead?.ok) {
    found(
      {
        kind: "fulltext",
        url: fullRead.read.url,
        via: fullRead.read.via,
        status: fullRead.status,
        facts: await fullTextFacts(fullRead.read.text),
      },
      fullRead.read.via === "firecrawl" ? "PDF via Firecrawl" : null
    );
  } else
    missed("fulltext", fullRead?.reason ?? "no arXiv id", fullRead?.status);
  let readmeText = "";
  if (repoRead?.ok) {
    readmeText = repoRead.value.readme;
    found({
      kind: "repo",
      url: `https://github.com/${repo}`,
      via: repoRead.via,
      status: repoRead.status,
      facts: repoRead.value,
    });
  } else missed("repo", repoRead?.reason ?? "no repo linked", repoRead?.status);

  // 3. An X thread and one model card, together. A thread is read only when a
  // link to it is known: a hand-attached id, one in paperswithcode.co's own
  // x_threads, or one in the README.
  const attached = ref.xPostIds ?? [];
  const linked = [
    ...(pwcBody ? pwcThreadIds(pwcBody) : []),
    ...xStatusIds(readmeText),
  ];
  const postId = attached[0] ?? linked[0] ?? null;
  const cardRepo = hf?.modelRepos[0] ?? pwc?.modelRepos[0] ?? null;
  const [xRead, cardRead] = await Promise.all([
    postId
      ? readSource(`https://api.fxtwitter.com/2/thread/${postId}`, ctx, {
          parse: jsonParser((body) => parseFxThread(body, authors)),
          headers: { Accept: "application/json" },
        })
      : null,
    cardRepo
      ? readSource(
          `https://huggingface.co/${cardRepo}/raw/main/README.md`,
          ctx,
          {
            parse: (text) => parseModelCard(text, cardRepo),
          }
        )
      : null,
  ]);
  if (xRead?.ok) {
    found(
      {
        kind: "x",
        url: `https://x.com/${xRead.value.handle.slice(1)}/status/${xRead.value.postId}`,
        via: xRead.via,
        status: xRead.status,
        facts: xRead.value,
        attached: attached[0] !== undefined,
      },
      attached[0] !== undefined ? "attached by hand" : "linked by a source"
    );
  } else
    missed(
      "x",
      xRead?.reason ?? "no link to a thread in any source",
      xRead?.status
    );
  if (cardRead?.ok) {
    found({
      kind: "model-card",
      url: `https://huggingface.co/${cardRepo}`,
      via: cardRead.via,
      status: cardRead.status,
      facts: cardRead.value,
    });
  } else
    missed(
      "model-card",
      cardRead?.reason ?? "no model cites the paper",
      cardRead?.status
    );

  // 4. The thumbnail, last, so it never costs the deck an X thread or a model
  // card: the figure came with the full text, the card costs one HEAD.
  const thumbnail = await pickThumbnail({
    arxivId: ref.arxivId,
    figure: fullRead?.ok ? (fullRead.read.text.figure ?? null) : null,
    onHf: hf !== null,
    repo,
    probeHf: () => hfThumbExists(ref.arxivId as string, budget),
  });

  return {
    paperId: ref.paperId,
    rows,
    coverage,
    thumbnail,
    subrequests: budget.used,
    firecrawl: firecrawl.used - firecrawlBefore,
    ms: (deps.now ?? Date.now)() - started,
  };
}

// ---- D1 ------------------------------------------------------------------

/**
 * One row per (paper, kind, url). The WHERE skips the write when facts, via and
 * status are the same, so a rerun on unchanged sources changes no row and
 * leaves fetched_at at the time the facts were last different.
 */
export const UPSERT_SOURCE_SQL = `INSERT INTO paper_sources (paper_id, kind, url, via, status, facts, fetched_at)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(paper_id, kind, url) DO UPDATE SET
  via = excluded.via,
  status = excluded.status,
  facts = excluded.facts,
  fetched_at = excluded.fetched_at
WHERE paper_sources.facts <> excluded.facts
  OR paper_sources.via <> excluded.via
  OR paper_sources.status <> excluded.status`;

/** Writes the rows of one dossier; returns how many rows were inserted or changed. */
export async function upsertSources(
  db: D1Database,
  paperId: string,
  rows: readonly DossierRow[],
  nowSec: number
): Promise<number> {
  if (rows.length === 0) return 0;
  const stmt = db.prepare(UPSERT_SOURCE_SQL);
  const results = await db.batch(
    rows.map((r) =>
      stmt.bind(
        paperId,
        r.kind,
        r.url,
        r.via,
        r.status,
        JSON.stringify(r.facts),
        nowSec
      )
    )
  );
  return results.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

export interface PaperSweep {
  paperId: string;
  title: string;
  found: number;
  changed: number;
  thumbnail: ThumbSource | null;
  subrequests: number;
  firecrawl: number;
  ms: number;
  coverage: Record<SourceKind, KindOutcome>;
}

export interface SweepResult {
  pool: number;
  due: number;
  swept: PaperSweep[];
  changed: number;
  subrequests: number;
  firecrawl: number;
  notes: string[];
  /** Rows written to `paper_trend_days` this run (0 when the day was already written). */
  trendDayRows?: number;
}

export interface SweepOptions {
  pool?: number;
  perRun?: number;
  firecrawlRunMax?: number;
  stepMs?: number;
  /** Papers to sweep whatever their schedule says (the script's). */
  only?: readonly string[];
  /** Hand-attached X post ids by paper id. */
  attach?: Readonly<Record<string, readonly string[]>>;
  /** paperswithcode.co ids by paper id, for a paper with no arXiv id. */
  pwcIds?: Readonly<Record<string, string>>;
}

function isDue(
  c: { dossierAt: number | null; dossierDue: number | null },
  nowSec: number
): boolean {
  return c.dossierAt === null
    ? c.dossierDue === null || c.dossierDue <= nowSec
    : c.dossierDue !== null && c.dossierDue <= nowSec;
}

/** Every scrape is counted before it is sent, so a failed one or one that changed no row still spends the day's cap. */
async function firecrawlGate(
  db: D1Database,
  key: string | undefined,
  runMax: number,
  nowMs: number
): Promise<FirecrawlGate> {
  if (!key) return new FirecrawlGate(undefined, 0, 0);
  const used = await usageToday(db, "paper_firecrawl", nowMs);
  return new FirecrawlGate(key, runMax, FIRECRAWL_DAY_MAX - used, () =>
    reserveUsage(db, "paper_firecrawl", 1, FIRECRAWL_DAY_MAX, nowMs)
  );
}

/**
 * The ingest `paper-dossier` step: of the top `pool` papers by trend score, the
 * first `perRun` whose sweep is due. First sight, then 6, 24 and 72 hours after
 * the paper was first seen, then frozen. A sweep that finds nothing is retried
 * in an hour.
 */
export async function sweepDossiers(
  env: { DB: D1Database; FIRECRAWL_API_KEY?: string },
  nowMs: number,
  opts: SweepOptions = {},
  deps: DossierDeps = {}
): Promise<SweepResult> {
  const db = env.DB;
  const nowSec = Math.floor(nowMs / 1000);
  const t0 = (deps.now ?? Date.now)();
  const candidates = await loadTrendCandidates(db, nowMs);
  const pool = await paperPool(db, candidates, opts.pool ?? DOSSIER_POOL);
  const due = (
    opts.only
      ? candidates.filter((c) => opts.only?.includes(c.paperId))
      : pool.filter((c) => isDue(c, nowSec))
  ).slice(0, opts.perRun ?? DOSSIER_PER_RUN);
  const result: SweepResult = {
    pool: pool.length,
    due: due.length,
    swept: [],
    changed: 0,
    subrequests: 0,
    firecrawl: 0,
    notes: [],
  };
  try {
    result.trendDayRows = await recordTrendDay(db, candidates, nowMs);
  } catch (error) {
    result.notes.push(
      `trend day failed: ${error instanceof Error ? error.message : "error"}`
    );
  }
  if (due.length === 0) return result;
  const gate = await firecrawlGate(
    db,
    env.FIRECRAWL_API_KEY,
    opts.firecrawlRunMax ?? FIRECRAWL_RUN_MAX,
    nowMs
  );
  for (const c of due) {
    if ((deps.now ?? Date.now)() - t0 > (opts.stepMs ?? DOSSIER_STEP_MS)) {
      result.notes.push(`${c.paperId} left for the next run: step time spent`);
      continue;
    }
    try {
      const known = await db
        .prepare(
          "SELECT url FROM paper_sources WHERE paper_id = ? AND kind = 'x'"
        )
        .bind(c.paperId)
        .all<{ url: string }>();
      const xPostIds = [
        ...(opts.attach?.[c.paperId] ?? []),
        ...(known.results ?? []).flatMap((r) => xStatusIds(r.url)),
      ];
      const dossier = await gatherDossier(
        {
          paperId: c.paperId,
          arxivId: normalizeArxivId(c.paperId),
          pwcId: opts.pwcIds?.[c.paperId] ?? null,
          authors: c.authors,
          xPostIds,
        },
        gate,
        deps
      );
      const changed = await upsertSources(db, c.paperId, dossier.rows, nowSec);
      await saveThumbnail(db, c.paperId, dossier.thumbnail, nowSec);
      const swept = dossier.rows.length > 0;
      await db
        .prepare(
          "UPDATE papers SET dossier_at = ?, dossier_due = ? WHERE paper_id = ?"
        )
        .bind(
          swept ? nowSec : c.dossierAt,
          swept
            ? nextDossierDue(c.firstSeenAt, nowSec)
            : nowSec + RETRY_AFTER_SEC,
          c.paperId
        )
        .run();
      result.swept.push({
        paperId: c.paperId,
        title: c.title,
        found: dossier.rows.length,
        changed,
        thumbnail: dossier.thumbnail?.source ?? null,
        subrequests: dossier.subrequests,
        firecrawl: dossier.firecrawl,
        ms: dossier.ms,
        coverage: dossier.coverage,
      });
      result.changed += changed;
      result.subrequests += dossier.subrequests;
      result.firecrawl += dossier.firecrawl;
    } catch (error) {
      result.notes.push(
        `${c.paperId} failed: ${error instanceof Error ? error.message : "error"}`
      );
      await db
        .prepare(
          "UPDATE papers SET dossier_due = ? WHERE paper_id = ? AND dossier_at IS NULL"
        )
        .bind(nowSec + RETRY_AFTER_SEC, c.paperId)
        .run();
    }
  }
  return result;
}
